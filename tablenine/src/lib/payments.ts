/**
 * Pure payment rules shared by the server, the guest's pages, the staff board and the tests: UPI links, which ways
 * to pay are open, what each payment state reads as, the bill's lines and the WhatsApp bill text.
 * No network, no database.
 */
import { formatPaise, type OrderStatus, orderLabel } from "@/lib/core";

export type PaymentMethod = "counter" | "online" | "upi";
export type PaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "refunded";

const upiIdPattern = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,49}$/;
const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** A UPI ID such as name@bank, as the database's check accepts it. */
export function isUpiId(value: string) {
  return value.length <= 100 && upiIdPattern.test(value);
}

/** A 15-character GSTIN: state code, PAN, entity number, Z and a check character. */
export function isGstin(value: string) {
  return gstinPattern.test(value);
}

/** 12345 paise → "123.45", with integer maths so no rounding creeps in. */
export function upiAmount(paise: number) {
  const whole = Math.max(0, Math.round(paise));
  return `${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
}

/** The first words of the restaurant's name, short enough for a UPI app's payment note. */
export function shortName(name: string, max = 20) {
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > 3 ? cut.slice(0, space) : cut).trim();
}

/** The upi://pay link a UPI app opens, with every value URL-encoded except "@", which some UPI apps want literal. */
export function upiPayLink({
  upiId,
  payeeName,
  amountPaise,
  restaurantName,
  orderNumber
}: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  restaurantName: string;
  orderNumber: number;
}) {
  const params: [string, string][] = [
    ["pa", upiId],
    ["pn", payeeName],
    ["am", upiAmount(amountPaise)],
    ["cu", "INR"],
    ["tn", `${shortName(restaurantName)} order ${orderNumber}`]
  ];
  return `upi://pay?${params.map(([key, value]) => `${key}=${encodeURIComponent(value).replaceAll("%40", "@")}`).join("&")}`;
}

export type PaymentSettings = {
  pay_at_counter: boolean;
  pay_online: boolean;
  pay_upi: boolean;
  upi_id: string | null;
};

/** Whether guests can pay by UPI: switched on, with a UPI ID to pay to. */
export function upiReady(settings: Pick<PaymentSettings, "pay_upi" | "upi_id">) {
  return settings.pay_upi && Boolean(settings.upi_id && isUpiId(settings.upi_id));
}

/** The ways to pay a guest can choose, in the order they are shown. */
export function paymentChoices(settings: PaymentSettings): PaymentMethod[] {
  const choices: PaymentMethod[] = [];
  if (settings.pay_at_counter) choices.push("counter");
  if (upiReady(settings)) choices.push("upi");
  if (settings.pay_online) choices.push("online");
  return choices;
}

/** Why the server refuses a way to pay, or null when it is open. */
export function paymentRefusal(payment: PaymentMethod, settings: PaymentSettings): string | null {
  if (payment === "counter" && !settings.pay_at_counter)
    return "Paying at the counter is off. Please choose another way to pay.";
  if (payment === "online" && !settings.pay_online) return "Online payment is off. Please choose another way to pay.";
  if (payment === "upi" && !upiReady(settings)) return "UPI payment is off. Please choose another way to pay.";
  return null;
}

/** How an order was paid, in a few words. */
export function paidByText(method: PaymentMethod) {
  if (method === "upi") return "Paid by UPI";
  if (method === "online") return "Paid online";
  return "Paid at the counter";
}

export type Tone = "paid" | "waiting" | "alert" | "plain";

/** The payment line staff read on an order: on the board, the showcase's read-only view and the bill. */
export function staffPaymentText(order: { payment_method: PaymentMethod; payment_status: PaymentStatus }): {
  text: string;
  tone: Tone;
} {
  const { payment_method: method, payment_status: status } = order;
  if (status === "paid") return { text: paidByText(method), tone: "paid" };
  if (status === "refunded") return { text: "Refunded", tone: "plain" };
  if (method === "upi")
    return status === "pending"
      ? { text: "Guest says paid. Check your UPI app", tone: "alert" }
      : { text: "UPI, not paid yet", tone: "waiting" };
  if (status === "failed") return { text: "Payment failed", tone: "alert" };
  if (method === "online") return { text: "Payment pending", tone: "waiting" };
  return { text: "Counter, unpaid", tone: "waiting" };
}

/** Whether staff can mark this order paid from the board. Razorpay orders are confirmed by Razorpay. */
export function staffCanMarkPaid(order: {
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  status: OrderStatus;
}) {
  if (order.status === "cancelled") return false;
  if (order.payment_method === "counter") return order.payment_status === "unpaid";
  if (order.payment_method === "upi") return order.payment_status === "unpaid" || order.payment_status === "pending";
  return false;
}

export type GuestPayment =
  | { kind: "paid"; text: string }
  | { kind: "upi-due" }
  | { kind: "upi-waiting" }
  | { kind: "counter"; text: string }
  | { kind: "refunded"; text: string };

export type GuestView = { stage: "active" | "complete" | "cancelled"; payment: GuestPayment; polling: boolean };

/** What the guest's order page shows, and whether it should keep asking for updates. */
export function guestView(order: {
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
}): GuestView {
  const { status, payment_status: paymentStatus, payment_method: method } = order;
  let payment: GuestPayment;
  if (paymentStatus === "paid") payment = { kind: "paid", text: paidByText(method) };
  else if (paymentStatus === "refunded") payment = { kind: "refunded", text: "Refunded" };
  else if (method === "upi") payment = paymentStatus === "pending" ? { kind: "upi-waiting" } : { kind: "upi-due" };
  else if (method === "online")
    payment = {
      kind: "counter",
      text:
        paymentStatus === "failed"
          ? "Payment failed. Please pay at the counter."
          : "Payment not finished. Please pay at the counter."
    };
  else payment = { kind: "counter", text: "Pay at the counter" };

  if (status === "cancelled") return { stage: "cancelled", payment, polling: false };
  if (status === "served" && (paymentStatus === "paid" || paymentStatus === "refunded"))
    return { stage: "complete", payment, polling: false };
  return { stage: "active", payment, polling: true };
}

export const normalPollMs = 5000;
export const upiPollMs = 4000;
export const upiFastPollWindowMs = 15 * 60_000;

/** How often the order page asks for updates: faster only while a UPI payment waits for staff, for 15 minutes. */
export function pollInterval(view: GuestView, waitingSinceMs: number | null, nowMs: number) {
  if (!view.polling) return null;
  if (view.payment.kind === "upi-waiting" && waitingSinceMs !== null && nowMs - waitingSinceMs < upiFastPollWindowMs)
    return upiPollMs;
  return normalPollMs;
}

export type BillItem = { id: string; name: string; choices: string; quantity: number; unit_price_paise: number };

/** The bill's lines and totals. Totals are the ones saved with the order, so the bill matches what was charged. */
export function billLines(order: {
  order_items: BillItem[];
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
}) {
  const lines = order.order_items.map((item) => ({
    id: item.id,
    name: item.name,
    choices: item.choices,
    quantity: item.quantity,
    unit: item.unit_price_paise,
    amount: item.unit_price_paise * item.quantity
  }));
  const itemsTotal = lines.reduce((sum, line) => sum + line.amount, 0);
  return {
    lines,
    subtotal: order.subtotal_paise,
    discount: order.discount_paise,
    tax: order.tax_paise,
    total: order.total_paise,
    matches:
      itemsTotal === order.subtotal_paise &&
      order.subtotal_paise - order.discount_paise + order.tax_paise === order.total_paise
  };
}

/**
 * GST on a restaurant bill is shown as equal CGST and SGST halves (the guest eats where the restaurant is, so the
 * supply is always within the state). An odd paisa goes to CGST so the two always add up to the tax charged. Null
 * when the tax isn't GST (a client abroad, say), which keeps one tax line.
 */
export function gstSplit(taxPaise: number, taxPercent: number | string, taxLabel: string) {
  if (taxPaise <= 0 || taxLabel.trim().toUpperCase() !== "GST") return null;
  const half = Number((Number(taxPercent) / 2).toFixed(3));
  if (!Number.isFinite(half) || half <= 0) return null;
  const sgst = Math.floor(taxPaise / 2);
  return { rate: `${half}%`, cgst: taxPaise - sgst, sgst };
}

/** The payment line on the guest's bill. */
export function billPaymentText(method: PaymentMethod, status: PaymentStatus) {
  if (status === "paid") return paidByText(method);
  if (status === "refunded") return "Refunded";
  if (method === "upi") return status === "pending" ? "UPI, waiting for the staff to confirm" : "UPI, not paid yet";
  if (method === "online") return "Online payment not finished. To pay at the counter";
  return "To pay at the counter";
}

const kolkata = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

/** The order's date and time as the restaurant's clock shows it, in India. */
export function billDateTime(iso: string) {
  return kolkata.format(new Date(iso));
}

/** A short bill summary for WhatsApp, with the link to the full bill. */
export function billSummaryText({
  restaurantName,
  orderNumber,
  totalPaise,
  paid,
  billUrl
}: {
  restaurantName: string;
  orderNumber: number;
  totalPaise: number;
  paid: PaymentMethod | null;
  billUrl: string;
}) {
  return [
    `Your bill from ${restaurantName}`,
    `Order ${orderLabel(orderNumber)}, total ${formatPaise(totalPaise)}${paid ? `. ${paidByText(paid)}.` : "."}`,
    `View the bill: ${billUrl}`
  ].join("\n");
}

/** A wa.me link: to a number (digits only, with the country code) or, without one, letting the sender choose. */
export function whatsAppShareLink(text: string, phone?: string | null) {
  const digits = phone ? phone.replace(/\D/g, "") : "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** The template's body values for the automatic bill message: name, order number, total, bill link. */
export function billTemplateValues(input: {
  restaurantName: string;
  orderNumber: number;
  totalPaise: number;
  billUrl: string;
}) {
  return [input.restaurantName, orderLabel(input.orderNumber), formatPaise(input.totalPaise), input.billUrl];
}
