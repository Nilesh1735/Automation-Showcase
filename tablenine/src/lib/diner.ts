import "server-only";
import { sendBillWhenPaid } from "@/lib/bill";
import {
  type CartLine,
  cleanText,
  maxOrderUnits,
  normaliseIndianMobile,
  orderTotals,
  orderUnitsText,
  priceCart
} from "@/lib/core";
import { hmacSha256Hex, randomCode, safeEqual } from "@/lib/crypto";
import { checkOrderToken, getMenu, getSettings, getTableByCode, type Settings } from "@/lib/data";
import { hasOtpSecret, isDemo, otpMode, otpSecret, whatsappConfig, whatsappDailyCodeLimit } from "@/lib/env";
import { limitMessage } from "@/lib/messages";
import { ordersOpen } from "@/lib/pause";
import { type PaymentMethod, paymentChoices, paymentRefusal } from "@/lib/payments";
import { requestIp, takeVisitorHit } from "@/lib/ratelimit";
import { createRazorpayOrder, verifyCheckoutSignature } from "@/lib/razorpay";
import { stayFromProof, stayIsOpen } from "@/lib/stays";
import { serviceClient } from "@/lib/supabase/server";
import { turnstileRefusal } from "@/lib/turnstile";
import { counterSpotRefusal, type GuestSpot, spotCheckLog, venueCheckOn } from "@/lib/venue";
import { sendWhatsAppCode } from "@/lib/whatsapp";

/** What the diner side may do, each step checked on the server. Used by the server actions in app/t/[code]. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const codeLifetimeMinutes = 10;
const maxCodesPerWindow = 3;
/** WhatsApp codes are paid messages to the number typed in, so one number gets at most one a minute and six a day. */
const maxPaidCodesPerMinute = 1;
const maxPaidCodesPerDay = 6;
/**
 * Per QR code, only as a ceiling: the per-network limit for one QR code (placeLimits in limiter.ts) is far lower, so
 * one device can't use up a table's or the counter's codes for everyone else.
 */
const maxCodesPerTable = 30;
/** A cafe counter serves everyone who walks in, so a pickup point allows more than one table does. */
const maxCodesPerPickupPoint = 150;
/** Tries at one code in total; each network gets only 5 of them (numberTries in limiter.ts). */
const maxTries = 15;
const proofLifetimeMs = 60 * 60 * 1000;
const orderWindowMinutes = 10;
/** The sales demo shows its code on screen anyway, so a fixed one is easier to type during a walkthrough. */
const demoCode = "123456";
/** Live (not cancelled) orders per QR code, so staff free a table by cancelling junk. One network gets far fewer. */
const maxOrdersPerTable = 24;
const maxOrdersPerPickupPoint = 120;
const payableStatuses = ["unpaid", "pending", "failed"] as const;
const tableCodeShape = /^[0-9a-f]{24}$/;
const proofShape = /^\d{13}\.[0-9a-f]{64}$/;
const inactiveTable = "This QR code isn't active. Please ask the staff.";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export type CodeCounts = {
  /** Codes for this number in the last 10 minutes. */
  phone: number;
  /** Codes for this number in the last minute and day (WhatsApp only). */
  phoneMinute?: number;
  phoneDay?: number;
  /** Codes from this QR code in the last 10 minutes. */
  table: number;
  /** WhatsApp codes sent by the whole site in the last day. */
  site?: number;
};

/**
 * Which limit, if any, a new code breaks. Each count includes the new code itself. The site-wide count applies only
 * to paid WhatsApp codes, as a ceiling on cost; on-screen demo codes cost nothing, so it never blocks guests there.
 */
export function codeLimitError(
  counts: CodeCounts,
  { pickup = false, paid = false, dailyLimit = Number.POSITIVE_INFINITY } = {}
): string | null {
  if (counts.phone > maxCodesPerWindow)
    return "Too many codes for this number. Please try again in a few minutes, or order without a number.";
  if (paid && (counts.phoneMinute ?? 0) > maxPaidCodesPerMinute)
    return "We've just sent a code to this number. Please check WhatsApp, or ask for a new one in a minute.";
  if (paid && (counts.phoneDay ?? 0) > maxPaidCodesPerDay)
    return "Too many codes for this number today. Please order without a number.";
  if (counts.table > (pickup ? maxCodesPerPickupPoint : maxCodesPerTable))
    return "Lots of codes from this QR code just now. Please ask the staff, or order without a number.";
  if (paid && (counts.site ?? 0) > dailyLimit)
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
 * Sends (or in the demo, shows) a one-time code for a mobile number. The cheapest checks come first: the input's
 * shape, then Turnstile, then one table lookup, then the per-visitor limits, and only then any writes. The code is
 * saved before the counts are taken, so requests that arrive together all see each other and can't slip past a limit
 * together.
 */
export async function requestCode(
  tableCode: string,
  phoneInput: string,
  turnstileToken?: string
): Promise<Result<{ phone: string; demoCode?: string }>> {
  if (!tableCodeShape.test(tableCode)) return { ok: false, error: inactiveTable };
  if (!phoneCheckAvailable()) return { ok: false, error: "The number check isn't set up yet." };
  const phone = normaliseIndianMobile(phoneInput);
  if (!phone) return { ok: false, error: "Enter a 10-digit Indian mobile number." };
  const human = await turnstileRefusal(turnstileToken, "diner", await requestIp(), false);
  if (human) return { ok: false, error: human };
  const table = await getTableByCode(tableCode);
  if (!table) return { ok: false, error: inactiveTable };

  const byWhatsApp = sendsByWhatsApp();
  const pass = await takeVisitorHit("code", { place: { code: tableCode, pickup: table.pickup }, paid: byWhatsApp });
  if (!pass.ok) return { ok: false, error: limitMessage("code", pass.scope, pass.retryAfterSeconds) };
  const refused = async (error: string) => {
    await pass.release();
    return { ok: false as const, error };
  };

  const db = serviceClient();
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
  const phoneWindowMinutes = byWhatsApp ? 24 * 60 : codeLifetimeMinutes;
  const [byPhone, byTable, bySite] = await Promise.all([
    db
      .from("otp_challenges")
      .select("created_at")
      .eq("phone", phone)
      .gte("created_at", minutesAgo(phoneWindowMinutes))
      .order("created_at", { ascending: false })
      .limit((byWhatsApp ? maxPaidCodesPerDay : maxCodesPerWindow) + 1),
    recent(minutesAgo(codeLifetimeMinutes)).eq("table_id", table.id),
    byWhatsApp ? recent(minutesAgo(24 * 60)) : Promise.resolve({ count: 0, error: null })
  ]);
  const phoneTimes = byPhone.error ? null : (byPhone.data ?? []).map((row) => new Date(row.created_at).getTime());
  const within = (minutes: number) =>
    phoneTimes ? phoneTimes.filter((at) => at >= Date.now() - minutes * 60_000).length : Number.POSITIVE_INFINITY;
  const dailyLimit = whatsappDailyCodeLimit();
  const counts = {
    phone: within(codeLifetimeMinutes),
    phoneMinute: within(1),
    phoneDay: phoneTimes ? phoneTimes.length : Number.POSITIVE_INFINITY,
    table: counted(byTable),
    site: counted(bySite)
  };
  const limitError = codeLimitError(counts, { pickup: table.pickup, paid: byWhatsApp, dailyLimit });
  if (limitError) {
    if (byWhatsApp && counts.site > dailyLimit)
      console.error(`TableNine: the daily ceiling of ${dailyLimit} WhatsApp codes was reached; codes are refused.`);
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
  const pass = await takeVisitorHit("verify", { number: phone });
  if (!pass.ok) return { ok: false, error: limitMessage("verify", pass.scope, pass.retryAfterSeconds) };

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

  await pass.release();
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
  payment: PaymentMethod;
  guest: { name: string; phone: string; proof: string; optIn: boolean } | null;
  /** Hotel rooms paying at checkout: the proof the guest got for typing the room PIN (src/lib/stays.ts). */
  stayProof?: string | null;
  /** The phone's position, sent when paying at the counter and the venue has a location saved. */
  location?: GuestSpot | null;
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

/**
 * Places an order. The cheapest checks come first: the input's shape and the number proof (no queries), then
 * Turnstile, then one table lookup, then the per-visitor limits; the menu, settings and table count come after, and
 * a refusal from then on gives the visitor's hit back.
 */
export async function placeOrder(input: PlaceOrderInput, turnstileToken?: string): Promise<Result<PlacedOrder>> {
  if (!tableCodeShape.test(input.tableCode)) return { ok: false, error: inactiveTable };
  if (input.cart.length === 0) return { ok: false, error: "Add something to your order first." };
  const phone = input.guest ? normaliseIndianMobile(input.guest.phone) : null;
  if (
    input.guest &&
    (!phone ||
      !proofShape.test(input.guest.proof) ||
      !phoneCheckAvailable() ||
      !(await checkProof(phone, input.guest.proof)))
  ) {
    return { ok: false, error: "Please check your number again." };
  }
  const human = await turnstileRefusal(turnstileToken, "diner", await requestIp(), true);
  if (human) return { ok: false, error: human };
  const table = await getTableByCode(input.tableCode);
  if (!table) return { ok: false, error: inactiveTable };
  // The room bill needs a PIN proof for this very room; checked before any limit is taken, as it costs no query.
  const stay = input.payment === "room" && table.room ? await stayFromProof(input.stayProof, table.id) : null;
  const stayId = stay?.stayId ?? null;
  if (input.payment === "room" && table.room && !stay)
    return { ok: false, error: "Please enter your room PIN again to add this to your room bill." };

  const pass = await takeVisitorHit("order", { place: { code: input.tableCode, pickup: table.pickup } });
  if (!pass.ok) return { ok: false, error: limitMessage("order", pass.scope, pass.retryAfterSeconds) };
  const refused = async (error: string): Promise<Result<PlacedOrder>> => {
    await pass.release();
    return { ok: false, error };
  };

  const loaded = await Promise.all([getSettings(), getMenu()]).catch(() => null);
  if (!loaded) return refused("We couldn't place your order. Please try again.");
  const [settings, menu] = loaded;
  if (!ordersOpen(settings, table.room))
    return refused(
      table.room
        ? `${settings.restaurant_name} isn't taking room orders right now. Please call the front desk.`
        : `${settings.restaurant_name} isn't taking orders right now. Please ask the staff.`
    );
  const refusal = paymentRefusal(input.payment, settings, table.room);
  if (refusal) return refused(refusal);
  if (input.payment === "counter" && venueCheckOn(settings))
    console.info(`TableNine: ${spotCheckLog(settings, input.location)}`);
  const away = input.payment === "counter" ? counterSpotRefusal(settings, input.location, canPayNow(settings)) : null;
  if (away) return refused(away);
  if (stay && !(await stayIsOpen(stay, table.id)))
    return refused("Your room PIN has changed or the room is checked out. Please ask the front desk.");

  const priced = priceCart(input.cart, menu.items, settings.tax_percent);
  if (priced.unavailable.length > 0)
    return refused(`${priced.unavailable.join(", ")} just sold out. Please update your order.`);
  if (priced.changed.length > 0)
    return refused(`The choices for ${priced.changed.join(", ")} have changed. Please remove it and add it again.`);
  if (priced.lines.length === 0) return refused("Add something to your order first.");
  if (priced.units > maxOrderUnits) return refused(orderUnitsText);

  const db = serviceClient();
  const { count: recentOrders, error: countError } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("table_id", table.id)
    .neq("status", "cancelled")
    .gte("created_at", minutesAgo(orderWindowMinutes));
  if (countError || tableOrderLimitReached(recentOrders ?? 0, table.pickup))
    return refused("Lots of orders from this QR code just now. Please ask the staff.");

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
  if (input.payment === "upi" && totals.total < 100) return failed(undefined, "UPI payment needs at least ₹1.");

  const { data: order, error } = await db
    .from("orders")
    .insert({
      table_id: table.id,
      table_label: table.label,
      pickup: table.pickup,
      stay_id: stayId,
      tax_percent: settings.tax_percent,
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
    .neq("status", "cancelled")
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
    if (data) {
      sendBillWhenPaid(order.id);
      return "paid";
    }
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

/** Whether a guest at a table has a way to pay other than the counter. */
function canPayNow(settings: Settings) {
  return paymentChoices(settings).some((choice) => choice !== "counter");
}

/**
 * The diner closed checkout without paying: they can pay at the counter (or the staff, in a room) instead. Like
 * choosing the counter at first, that needs them at the venue, except in a hotel room.
 */
export async function switchToCounter(
  orderId: string,
  token: string,
  location?: GuestSpot | null
): Promise<Result<null>> {
  if (!(await checkOrderToken(orderId, token))) return { ok: false, error: "We couldn't find that order." };
  const db = serviceClient();
  const { data: order } = await db.from("orders").select("room").eq("id", orderId).maybeSingle();
  if (!order) return { ok: false, error: "We couldn't find that order." };
  if (!order.room) {
    const settings = await getSettings().catch(() => null);
    if (!settings) return { ok: false, error: "That didn't go through. Please try again, or tell the staff." };
    if (venueCheckOn(settings)) console.info(`TableNine: ${spotCheckLog(settings, location)} (switching to counter)`);
    const away = counterSpotRefusal(settings, location, false);
    if (away) return { ok: false, error: `${away} Or try paying again.` };
  }
  const { data } = await db
    .from("orders")
    .update({ payment_method: "counter", payment_status: "unpaid" })
    .eq("id", orderId)
    .in("payment_method", ["online", "upi"])
    .in("payment_status", [...payableStatuses])
    .select("id")
    .maybeSingle();
  return data ? { ok: true, value: null } : { ok: false, error: "This order is already paid." };
}

/**
 * The guest says they paid by UPI: the order waits for staff to see the money and mark it paid. Only an unpaid UPI
 * order moves, so asking twice, or after staff marked it paid, changes nothing.
 */
export async function markUpiSent(orderId: string, token: string): Promise<Result<null>> {
  if (!(await checkOrderToken(orderId, token))) return { ok: false, error: "We couldn't find that order." };
  const { error } = await serviceClient()
    .from("orders")
    .update({ payment_status: "pending" })
    .eq("id", orderId)
    .eq("payment_method", "upi")
    .eq("payment_status", "unpaid")
    .neq("status", "cancelled");
  return error
    ? { ok: false, error: "That didn't go through. Please try again, or tell the staff." }
    : { ok: true, value: null };
}

/* Feedback ------------------------------------------------------------------------------------------------------- */

export const maxFeedbackComment = 500;

/**
 * The guest's 1-5 stars and an optional comment on a served order, once per order. Saved for the owner and managers
 * to read; only the server writes it, after checking the order's link.
 */
export async function leaveFeedback(
  orderId: string,
  token: string,
  rating: number,
  comment: string
): Promise<Result<null>> {
  if (!(await checkOrderToken(orderId, token))) return { ok: false, error: "We couldn't find that order." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "Please pick 1 to 5 stars." };
  const db = serviceClient();
  const { data: order } = await db.from("orders").select("status").eq("id", orderId).maybeSingle();
  if (order?.status !== "served") return { ok: false, error: "You can rate your order once it's served." };
  const { error } = await db.from("order_feedback").insert({
    order_id: orderId,
    rating,
    comment: comment.replace(/\s+/g, " ").trim().slice(0, maxFeedbackComment)
  });
  if (error?.code === "23505") return { ok: false, error: "Thanks, we already have your rating for this order." };
  return error ? { ok: false, error: "That didn't save. Please try again." } : { ok: true, value: null };
}
