/**
 * Pure billing rules shared by the console's pages, actions and tests: money, UPI links, invoice numbers, statuses and
 * the WhatsApp message for a payment link. No network, no database.
 */

export type SubscriptionStatus = "unpaid" | "trial" | "active" | "due" | "overdue" | "expired" | "paused" | "cancelled";
export type InvoiceStatus = "open" | "client_says_paid" | "paid" | "cancelled";
export type Cycle = "monthly" | "yearly";

export const statusNames: Record<SubscriptionStatus, string> = {
  unpaid: "Not paid yet",
  trial: "Free period",
  active: "Active",
  due: "Due soon",
  overdue: "Overdue",
  expired: "Expired",
  paused: "Paused",
  cancelled: "Cancelled"
};

/** Ink for working copies, red for those that need attention, plain for the rest. */
export function statusTone(status: SubscriptionStatus): "ink" | "red" | "plain" {
  if (status === "active" || status === "trial") return "ink";
  if (status === "due" || status === "overdue" || status === "expired" || status === "unpaid") return "red";
  return "plain";
}

/** Whether a client's copy works: everything but these keeps running. */
export function copyRuns(status: SubscriptionStatus) {
  return status !== "unpaid" && status !== "expired" && status !== "paused" && status !== "cancelled";
}

export const invoiceStatusNames: Record<InvoiceStatus, string> = {
  open: "Waiting for payment",
  client_says_paid: "Client says paid",
  paid: "Paid",
  cancelled: "Cancelled"
};

export const cycleNames: Record<Cycle, string> = { monthly: "Monthly", yearly: "Yearly" };

/** 100050 paise → "₹1,000.50"; whole rupees drop the paise. */
export function rupees(paise: number) {
  const whole = Math.round(paise);
  const value = whole / 100;
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: whole % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  })}`;
}

/** "1,000", "999.5" or "₹ 1000.50" typed in a form → paise, or null when it isn't an amount. */
export function parseRupees(text: string) {
  const clean = text.replace(/[₹,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole = "0", fraction = ""] = clean.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** A price after the offer, rounded down to a whole rupee: ₹3,499 at 20% off is ₹2,799. As offer_price in the database. */
export function offerPrice(paise: number, percent: number) {
  return percent === 0 ? paise : Math.max(100, Math.floor((paise * (100 - percent)) / 10000) * 100);
}

/** "20% off ₹3,499" for a discounted link, or nothing at full price. */
export const discountNote = (listPaise: number, percent: number) =>
  percent > 0 ? `${percent}% off ${rupees(listPaise)}` : "";

/** 12345 paise → "123.45", with integer maths so no rounding creeps in (as TableNine). */
export function upiAmount(paise: number) {
  const whole = Math.max(0, Math.round(paise));
  return `${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
}

/** The first words of a name, short enough for a UPI app's payment note (as TableNine). */
export function shortName(name: string, max = 20) {
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > 3 ? cut.slice(0, space) : cut).trim();
}

export const invoiceNumber = (number: number) => `SN-${String(number).padStart(4, "0")}`;

/** The upi://pay link a UPI app opens, every value URL-encoded except "@", which some UPI apps want literal. */
export function upiPayLink({
  upiId,
  payeeName,
  amountPaise,
  clientName,
  number
}: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  clientName: string;
  number: number;
}) {
  const params: [string, string][] = [
    ["pa", upiId],
    ["pn", payeeName],
    ["am", upiAmount(amountPaise)],
    ["cu", "INR"],
    ["tn", `SyncNine ${shortName(clientName, 16)} ${invoiceNumber(number)}`]
  ];
  return `upi://pay?${params.map(([key, value]) => `${key}=${encodeURIComponent(value).replaceAll("%40", "@")}`).join("&")}`;
}

/** A UPI transaction reference: 12 digits. */
export const isUtr = (value: string) => /^\d{12}$/.test(value);

export const isUpiId = (value: string) => /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(value);

/** A 15-character GSTIN: state code, PAN, entity number, Z and a check character (as TableNine). */
export const isGstin = (value: string) => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value);

export function payUrl(site: string, invoiceId: string, key: string) {
  return `${site}/pay/${invoiceId}?k=${key}`;
}

/** "2026-12-18" → "18 Dec 2026". Dates are business dates, so they're read as calendar days, not moments. */
export function dateLabel(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return "";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, day ?? 1)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

/** The message for "Send on WhatsApp", which opens WhatsApp with it ready to send. */
export function paymentMessage({
  clientName,
  planName,
  amountPaise,
  discount = "",
  periodStart,
  periodEnd,
  link
}: {
  clientName: string;
  planName: string;
  amountPaise: number;
  /** From discountNote, so the client sees what the offer saves them. */
  discount?: string;
  periodStart: string;
  periodEnd: string;
  link: string;
}) {
  return [
    `Hi ${clientName},`,
    `Your SyncNine ${planName} plan for ${dateLabel(periodStart)} to ${dateLabel(periodEnd)} is ${rupees(amountPaise)}${discount ? ` (${discount})` : ""}.`,
    `Pay by UPI here: ${link}`,
    "Thank you."
  ].join("\n");
}

/** wa.me link to a number (digits with country code), or to any chat when there's no number. */
export function whatsappLink(phone: string, text: string) {
  const to = /^\d{8,15}$/.test(phone) ? phone : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

/** A WhatsApp number typed in a form: digits with country code, or null. */
export function normalizePhone(value: string) {
  let digits = value.replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** A copy's address typed in a form: https, host only, no trailing slash. */
export function normalizeSiteUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) return null;
    return `https://${url.host.toLowerCase()}`;
  } catch {
    return null;
  }
}
