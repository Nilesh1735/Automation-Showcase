import "server-only";
import { type CartLine, cleanText, normaliseIndianMobile, orderTotals, priceCart } from "@/lib/core";
import { hmacSha256Hex, randomCode, safeEqual } from "@/lib/crypto";
import { checkOrderToken, getMenu, getSettings, getTableByCode } from "@/lib/data";
import { hasOtpSecret, isDemo, otpMode, otpSecret, whatsappConfig } from "@/lib/env";
import { createRazorpayOrder, verifyCheckoutSignature } from "@/lib/razorpay";
import { limitMessage } from "@/lib/messages";
import { takeVisitorHit } from "@/lib/ratelimit";
import { serviceClient } from "@/lib/supabase/server";
import { sendWhatsAppCode } from "@/lib/whatsapp";

/** What the diner side may do, each step checked on the server. Used by the server actions in app/t/[code]. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const codeLifetimeMinutes = 10;
const maxCodesPerWindow = 3;
const maxCodesPerTable = 20;
/** A cafe counter serves everyone who walks in, so a pickup point allows more than one table does. */
const maxCodesPerPickupPoint = 60;
const maxCodesPerHour = 200;
const maxTries = 5;
const proofLifetimeMs = 60 * 60 * 1000;
const orderWindowMinutes = 10;
/** The sales demo shows its code on screen anyway, so a fixed one is easier to type during a walkthrough. */
const demoCode = "123456";
const maxOrdersPerTable = 8;
const maxOrdersPerPickupPoint = 40;
const payableStatuses = ["unpaid", "pending", "failed"] as const;

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Which limit, if any, a new code breaks. Each count includes the new code itself. */
export function codeLimitError(counts: { phone: number; table: number; site: number }, pickup = false): string | null {
  if (counts.phone > maxCodesPerWindow)
    return "Too many codes for this number. Please try again in a few minutes, or order without a number.";
  if (counts.table > (pickup ? maxCodesPerPickupPoint : maxCodesPerTable))
    return "Lots of codes from this QR code just now. Please ask the staff, or order without a number.";
  if (counts.site > maxCodesPerHour)
    return "We're sending a lot of codes right now. Please try again later, or order without a number.";
  return null;
}

/** Whether a table has placed as many orders as it may in the current window. */
export function tableOrderLimitReached(recentOrders: number, pickup = false) {
  return recentOrders >= orderLimit(pickup);
}

function orderLimit(pickup: boolean) {
  return pickup ? maxOrdersPerPickupPoint : maxOrdersPerTable;
}

/** Codes sent by WhatsApp. */
function sendsByWhatsApp() {
  return otpMode() === "whatsapp" && whatsappConfig() !== null;
}

/**
 * Real codes by WhatsApp, or the on-screen code of the sales demo. Without either, or without OTP_SECRET, the number
 * check stays off. OTP_MODE=whatsapp with WhatsApp not set up never falls back to the on-screen code.
 */
export function phoneCheckAvailable() {
  if (!hasOtpSecret()) return false;
  return sendsByWhatsApp() || (otpMode() === "demo" && isDemo());
}

async function hashCode(phone: string, code: string) {
  return hmacSha256Hex(otpSecret(), `otp|${phone}|${code}`);
}

/**
 * Sends (or in the demo, shows) a one-time code for a mobile number. The code is saved before the counts are taken,
 * so requests that arrive together all see each other and can't slip past a limit together.
 */
export async function requestCode(
  tableCode: string,
  phoneInput: string
): Promise<Result<{ phone: string; demoCode?: string }>> {
  const table = await getTableByCode(tableCode);
  if (!table) return { ok: false, error: "This QR code isn't active. Please ask the staff." };
  if (!phoneCheckAvailable()) return { ok: false, error: "The number check isn't set up yet." };
  const phone = normaliseIndianMobile(phoneInput);
  if (!phone) return { ok: false, error: "Enter a 10-digit Indian mobile number." };
  const pass = await takeVisitorHit("code");
  if (!pass.ok) return { ok: false, error: limitMessage("code", pass.scope, pass.retryAfterSeconds) };
  const refused = async (error: string) => {
    await pass.release();
    return { ok: false as const, error };
  };

  const db = serviceClient();
  const byWhatsApp = sendsByWhatsApp();
  const code = byWhatsApp ? randomCode() : demoCode;
  const { data: challenge, error } = await db
    .from("otp_challenges")
    .insert({
      phone,
      table_id: table.id,
      code_hash: await hashCode(phone, code),
      expires_at: new Date(Date.now() + codeLifetimeMinutes * 60_000).toISOString()
    })
    .select("id")
    .single();
  if (error || !challenge) return refused("We couldn't send the code. Please try again.");

  const counted = (result: { count: number | null; error: unknown }) =>
    result.error ? Number.POSITIVE_INFINITY : (result.count ?? 0);
  const recent = (since: string) =>
    db.from("otp_challenges").select("id", { count: "exact", head: true }).gte("created_at", since);
  const [byPhone, byTable, bySite] = await Promise.all([
    recent(minutesAgo(codeLifetimeMinutes)).eq("phone", phone),
    recent(minutesAgo(codeLifetimeMinutes)).eq("table_id", table.id),
    recent(minutesAgo(60))
  ]);
  const limitError = codeLimitError(
    { phone: counted(byPhone), table: counted(byTable), site: counted(bySite) },
    table.pickup
  );
  if (limitError) {
    await db.from("otp_challenges").delete().eq("id", challenge.id);
    return refused(limitError);
  }

  if (byWhatsApp) {
    if (!(await sendWhatsAppCode(phone, code))) {
      await db.from("otp_challenges").update({ expires_at: new Date().toISOString() }).eq("id", challenge.id);
      return { ok: false, error: "We couldn't send the code. Please try again." };
    }
    return { ok: true, value: { phone } };
  }
  return { ok: true, value: { phone, demoCode } };
}

/** Checks the code. On success returns a short-lived proof that this browser checked the number. */
export async function verifyCode(
  phoneInput: string,
  codeInput: string
): Promise<Result<{ phone: string; proof: string; returning: boolean }>> {
  const phone = normaliseIndianMobile(phoneInput);
  const code = codeInput.replace(/\s/g, "");
  if (!phoneCheckAvailable()) return { ok: false, error: "The number check isn't set up yet." };
  if (!phone || !/^\d{6}$/.test(code)) return { ok: false, error: "Enter the 6-digit code." };

  const db = serviceClient();
  const { data: challenge } = await db
    .from("otp_challenges")
    .select("id, code_hash, attempts, expires_at, verified_at")
    .eq("phone", phone)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!challenge || challenge.verified_at || new Date(challenge.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "That code has expired. Send a new one." };
  }
  if (challenge.attempts >= maxTries) return { ok: false, error: "Too many wrong tries. Send a new code." };
  const { data: tries, error: triesError } = await db.rpc("otp_attempt", { challenge: challenge.id });
  if (triesError || typeof tries !== "number") return { ok: false, error: "Too many wrong tries. Send a new code." };

  if (!safeEqual(challenge.code_hash, await hashCode(phone, code)))
    return { ok: false, error: "That code doesn't match. Try again." };

  await db.from("otp_challenges").update({ verified_at: new Date().toISOString() }).eq("id", challenge.id);
  const { data: guest } = await db.from("guests").select("welcome_offer_used").eq("phone", phone).maybeSingle();
  const expiresAt = Date.now() + proofLifetimeMs;
  const proof = `${expiresAt}.${await hmacSha256Hex(otpSecret(), `proof|${phone}|${expiresAt}`)}`;
  return { ok: true, value: { phone, proof, returning: Boolean(guest?.welcome_offer_used) } };
}

async function checkProof(phone: string, proof: string) {
  const [expires, signature] = proof.split(".");
  const expiresAt = Number(expires);
  if (!signature || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  return safeEqual(signature, await hmacSha256Hex(otpSecret(), `proof|${phone}|${expiresAt}`));
}

export type PlaceOrderInput = {
  tableCode: string;
  cart: CartLine[];
  note: string;
  payment: "counter" | "online";
  guest: { name: string; phone: string; proof: string; optIn: boolean } | null;
};

export type PlacedOrder = {
  orderId: string;
  token: string;
  number: number;
  checkout: {
    keyId: string;
    razorpayOrderId: string;
    amount: number;
    currency: string;
    name: string;
    color: string;
    contact: string;
  } | null;
};

export async function placeOrder(input: PlaceOrderInput): Promise<Result<PlacedOrder>> {
  const [table, settings, menu] = await Promise.all([getTableByCode(input.tableCode), getSettings(), getMenu()]);
  if (!table) return { ok: false, error: "This QR code isn't active. Please ask the staff." };
  if (!settings.accepting_orders)
    return { ok: false, error: `${settings.restaurant_name} isn't taking orders right now. Please ask the staff.` };
  if (input.payment === "counter" && !settings.pay_at_counter)
    return { ok: false, error: "Please pay online for this order." };
  if (input.payment === "online" && !settings.pay_online)
    return { ok: false, error: "Online payment is off. Please pay at the counter." };

  const priced = priceCart(input.cart, menu.items, settings.tax_percent);
  if (priced.unavailable.length > 0) {
    return { ok: false, error: `${priced.unavailable.join(", ")} just sold out. Please update your order.` };
  }
  if (priced.changed.length > 0) {
    return {
      ok: false,
      error: `The choices for ${priced.changed.join(", ")} have changed. Please remove it and add it again.`
    };
  }
  if (priced.lines.length === 0) return { ok: false, error: "Add something to your order first." };

  const db = serviceClient();
  const { count: recentOrders, error: countError } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("table_id", table.id)
    .gte("created_at", minutesAgo(orderWindowMinutes));
  if (countError || tableOrderLimitReached(recentOrders ?? 0, table.pickup)) {
    return { ok: false, error: "Lots of orders from this QR code just now. Please ask the staff." };
  }
  const phone = input.guest ? normaliseIndianMobile(input.guest.phone) : null;
  if (input.guest && (!phone || !phoneCheckAvailable() || !(await checkProof(phone, input.guest.proof)))) {
    return { ok: false, error: "Please check your number again." };
  }

  const pass = await takeVisitorHit("order");
  if (!pass.ok) return { ok: false, error: limitMessage("order", pass.scope, pass.retryAfterSeconds) };

  let guestId: string | null = null;
  let guestName = "";
  let offerText = "";
  let contact = "";
  if (input.guest && phone) {
    contact = phone;
    guestName = cleanText(input.guest.name, 60);
    const now = new Date().toISOString();
    const { data: existing } = await db
      .from("guests")
      .select("id, name, visits, marketing_opt_in")
      .eq("phone", phone)
      .maybeSingle();
    // On the showcase the code is shown on screen, so the number isn't proven and can't be signed up for offers.
    const optIn = Boolean(existing?.marketing_opt_in) || (input.guest.optIn && !isDemo());
    const values = {
      phone,
      name: guestName || existing?.name || "",
      visits: (existing?.visits ?? 0) + 1,
      last_seen: now,
      marketing_opt_in: optIn,
      ...(optIn && !existing?.marketing_opt_in ? { opt_in_at: now, opt_out_at: null } : {})
    };
    const { data: guest, error } = await db
      .from("guests")
      .upsert(values, { onConflict: "phone" })
      .select("id, name")
      .single();
    if (error || !guest) {
      await pass.release();
      return { ok: false, error: "We couldn't save your details. Please try again." };
    }
    guestId = guest.id;
    guestName = guest.name;
    if (settings.welcome_offer_enabled) {
      // One conditional update, so two orders placed at once can't both get the offer.
      const { data: claimed } = await db
        .from("guests")
        .update({ welcome_offer_used: true })
        .eq("phone", phone)
        .eq("welcome_offer_used", false)
        .select("id")
        .maybeSingle();
      if (claimed) offerText = settings.welcome_offer;
    }
  }

  const failed = async (
    orderId?: string,
    error = "We couldn't place your order. Please try again."
  ): Promise<Result<PlacedOrder>> => {
    if (orderId) await db.from("orders").delete().eq("id", orderId);
    if (offerText && guestId) await db.from("guests").update({ welcome_offer_used: false }).eq("id", guestId);
    await pass.release();
    return { ok: false, error };
  };

  const totals = orderTotals(priced.subtotal, settings.tax_percent, offerText ? settings.welcome_discount_percent : 0);
  if (input.payment === "online" && totals.total < 100) return failed(undefined, "Online payment needs at least ₹1.");

  const { data: order, error } = await db
    .from("orders")
    .insert({
      table_id: table.id,
      table_label: table.label,
      pickup: table.pickup,
      guest_id: guestId,
      guest_name: guestName,
      note: cleanText(input.note, 200),
      offer_text: offerText,
      payment_method: input.payment,
      payment_status: input.payment === "online" ? "pending" : "unpaid",
      subtotal_paise: priced.subtotal,
      discount_paise: totals.discount,
      tax_paise: totals.tax,
      total_paise: totals.total
    })
    .select("id, number")
    .single();
  if (error || !order) return failed();

  // Counted again after the insert, so orders sent together all see each other and can't slip past the limit.
  const { count: ordersNow, error: recountError } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("table_id", table.id)
    .gte("created_at", minutesAgo(orderWindowMinutes));
  if (recountError || (ordersNow ?? 0) > orderLimit(table.pickup)) {
    return failed(order.id, "Lots of orders from this QR code just now. Please ask the staff.");
  }

  const { error: itemsError } = await db
    .from("order_items")
    .insert(priced.lines.map((line) => ({ ...line, order_id: order.id })));
  if (itemsError) return failed(order.id);
  const { data: access, error: accessError } = await db
    .from("order_access")
    .insert({ order_id: order.id })
    .select("token")
    .single();
  if (accessError || !access) return failed(order.id);

  let checkout: PlacedOrder["checkout"] = null;
  if (input.payment === "online") {
    try {
      const razorpay = await createRazorpayOrder(totals.total, `order-${order.number}`, {
        order_id: order.id,
        table: table.label
      });
      if (!razorpay) throw new Error("Razorpay isn't set up");
      await db.from("orders").update({ razorpay_order_id: razorpay.id }).eq("id", order.id);
      checkout = {
        keyId: razorpay.keyId,
        razorpayOrderId: razorpay.id,
        amount: razorpay.amount,
        currency: razorpay.currency,
        name: settings.restaurant_name,
        color: settings.brand_color,
        contact
      };
    } catch {
      await db.from("orders").update({ payment_method: "counter", payment_status: "unpaid" }).eq("id", order.id);
    }
  }
  return { ok: true, value: { orderId: order.id, token: access.token, number: order.number, checkout } };
}

/* Payments ------------------------------------------------------------------------------------------------------- */

type PaymentOrder = {
  id: string;
  number: number;
  status: string;
  payment_status: string;
  total_paise: number;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
};

const paymentOrderColumns = "id, number, status, payment_status, total_paise, razorpay_order_id, razorpay_payment_id";

/**
 * What a captured payment may do to an order: mark it paid only from unpaid, pending or failed. A cancelled order
 * keeps its status (the payment is recorded and needs a refund), and paid or refunded orders are left alone.
 */
export function capturedPaymentEffect(order: {
  status: string;
  payment_status: string;
}): "mark-paid" | "record-only" | "none" {
  if (order.status === "cancelled") return "record-only";
  return (payableStatuses as readonly string[]).includes(order.payment_status) ? "mark-paid" : "none";
}

/** Whether a webhook's payment is a capture of exactly the order's total. */
export function capturedPaymentMatches(payment: { status?: string; amount?: number }, order: { total_paise: number }) {
  return payment.status === "captured" && payment.amount === order.total_paise;
}

async function recordCapturedPayment(order: PaymentOrder, paymentId: string): Promise<"paid" | "cancelled" | "none"> {
  const db = serviceClient();
  const effect = capturedPaymentEffect(order);
  if (effect === "record-only") {
    console.warn(
      `TableNine: payment ${paymentId} was captured for cancelled order ${order.number}. Refund it in Razorpay.`
    );
    await db
      .from("orders")
      .update({ razorpay_payment_id: paymentId })
      .eq("id", order.id)
      .is("razorpay_payment_id", null);
    return "cancelled";
  }
  if (effect === "mark-paid") {
    const { data } = await db
      .from("orders")
      .update({ payment_status: "paid", payment_method: "online", razorpay_payment_id: paymentId })
      .eq("id", order.id)
      .in("payment_status", [...payableStatuses])
      .neq("status", "cancelled")
      .select("id")
      .maybeSingle();
    if (data) return "paid";
    const { data: now } = await db.from("orders").select(paymentOrderColumns).eq("id", order.id).maybeSingle();
    if (!now) return "none";
    if (capturedPaymentEffect(now as PaymentOrder) === "record-only")
      return recordCapturedPayment(now as PaymentOrder, paymentId);
    order = now as PaymentOrder;
  }
  if (order.razorpay_payment_id !== paymentId) {
    console.warn(
      `TableNine: payment ${paymentId} was captured for order ${order.number}, which is already ${order.payment_status}. Check for a double payment.`
    );
  }
  return "none";
}

/** Marks an online order paid after checking Razorpay's signature against the order we created. */
export async function confirmPayment(
  orderId: string,
  token: string,
  paymentId: string,
  signature: string
): Promise<Result<null>> {
  if (!(await checkOrderToken(orderId, token))) return { ok: false, error: "We couldn't find that order." };
  const { data } = await serviceClient().from("orders").select(paymentOrderColumns).eq("id", orderId).maybeSingle();
  const order = data as PaymentOrder | null;
  if (!order?.razorpay_order_id) return { ok: false, error: "We couldn't find that order." };
  if (order.payment_status === "paid") return { ok: true, value: null };
  if (!(await verifyCheckoutSignature(order.razorpay_order_id, paymentId, signature))) {
    return { ok: false, error: "We couldn't confirm the payment. Please show this screen to the staff." };
  }
  const outcome = await recordCapturedPayment(order, paymentId);
  if (outcome === "cancelled")
    return { ok: false, error: "This order was cancelled. Please show this screen to the staff for a refund." };
  return { ok: true, value: null };
}

export type RazorpayPayment = { id?: string; order_id?: string; status?: string; amount?: number };

/** Applies a verified Razorpay webhook event (payment.captured or payment.failed) to its order. */
export async function applyPaymentEvent(
  event: string | undefined,
  payment: RazorpayPayment | undefined
): Promise<void> {
  if (!payment?.id || !payment.order_id) return;
  const db = serviceClient();
  const { data } = await db
    .from("orders")
    .select(paymentOrderColumns)
    .eq("razorpay_order_id", payment.order_id)
    .maybeSingle();
  const order = data as PaymentOrder | null;
  if (!order) return;
  if (event === "payment.captured") {
    if (!capturedPaymentMatches(payment, order)) {
      console.warn(
        `TableNine: ignored payment ${payment.id} for order ${order.number}: its amount or status doesn't match the order.`
      );
      return;
    }
    await recordCapturedPayment(order, payment.id);
  } else if (event === "payment.failed") {
    await db.from("orders").update({ payment_status: "failed" }).eq("id", order.id).eq("payment_status", "pending");
  }
}

/** The diner closed checkout without paying: they can pay at the counter instead. */
export async function switchToCounter(orderId: string, token: string): Promise<Result<null>> {
  if (!(await checkOrderToken(orderId, token))) return { ok: false, error: "We couldn't find that order." };
  const { data } = await serviceClient()
    .from("orders")
    .update({ payment_method: "counter", payment_status: "unpaid" })
    .eq("id", orderId)
    .in("payment_status", [...payableStatuses])
    .select("id")
    .maybeSingle();
  return data ? { ok: true, value: null } : { ok: false, error: "This order is already paid." };
}
