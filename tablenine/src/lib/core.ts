/**
 * Pure rules shared by the server and the tests: money, phone numbers, order totals and validation.
 * No network, no database.
 */

const wholeRupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

/** 25050 paise → "₹250.50"; whole rupees drop the decimals. */
export function formatPaise(paise: number) {
  return (paise % 100 === 0 ? wholeRupees : withPaise).format(paise / 100);
}

/** "250.50" or "250" typed by staff → 25050 paise, or null when it isn't a price. */
export function parseRupees(input: string) {
  const text = input.replace(/[₹,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const [whole = "0", fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** An Indian mobile number as +91XXXXXXXXXX, or null. Accepts spaces, dashes and a leading +91, 91 or 0. */
export function normaliseIndianMobile(input: string) {
  let digits = input.replace(/[\s()-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

/** "+919876543210" → "+91 98•••••210" for staff screens. */
export function maskPhone(phone: string) {
  const digits = phone.replace(/^\+91/, "");
  if (digits.length !== 10) return phone;
  return `+91 ${digits.slice(0, 2)}•••••${digits.slice(7)}`;
}

export type CartLine = { itemId: string; quantity: number };
export type PricedItem = { id: string; name: string; veg: boolean; price_paise: number; available: boolean };
export type PricedLine = {
  menu_item_id: string;
  name: string;
  veg: boolean;
  unit_price_paise: number;
  quantity: number;
};

export const maxLineQuantity = 50;
export const maxLines = 40;

/**
 * Prices a cart from the menu as stored on the server, never from what the browser sends. Unknown or sold-out
 * dishes are reported so the diner can be told.
 */
export function priceCart(cart: CartLine[], menu: PricedItem[], taxPercent: number) {
  const byId = new Map(menu.map((item) => [item.id, item]));
  const merged = new Map<string, number>();
  for (const line of cart.slice(0, maxLines)) {
    const quantity = Math.floor(Number(line.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    merged.set(line.itemId, Math.min(maxLineQuantity, (merged.get(line.itemId) ?? 0) + quantity));
  }
  const lines: PricedLine[] = [];
  const unavailable: string[] = [];
  for (const [itemId, quantity] of merged) {
    const item = byId.get(itemId);
    if (!item?.available) {
      unavailable.push(item?.name ?? "A dish");
      continue;
    }
    lines.push({ menu_item_id: item.id, name: item.name, veg: item.veg, unit_price_paise: item.price_paise, quantity });
  }
  const subtotal = lines.reduce((sum, line) => sum + line.unit_price_paise * line.quantity, 0);
  return { lines, unavailable, subtotal, ...orderTotals(subtotal, taxPercent, 0) };
}

/** A discount comes off the items first, and tax is worked out on what is left, as GST is in India. */
export function orderTotals(subtotal: number, taxPercent: number, discountPercent: number) {
  const percent = Math.min(100, Math.max(0, discountPercent));
  const discount = Math.round((subtotal * percent) / 100);
  const tax = Math.round(((subtotal - discount) * Math.max(0, taxPercent)) / 100);
  return { discount, tax, total: subtotal - discount + tax };
}

export const orderStatuses = ["placed", "preparing", "ready", "served", "cancelled"] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const statusNames: Record<OrderStatus, string> = {
  placed: "New",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  cancelled: "Cancelled"
};

/** What the diner sees for each status. */
export const dinerStatus: Record<OrderStatus, string> = {
  placed: "Your order is with the kitchen",
  preparing: "The kitchen is preparing your order",
  ready: "Your order is ready",
  served: "Served. Enjoy your meal.",
  cancelled: "This order was cancelled. Please ask the staff."
};

/** The kitchen's next step for an order, or null when it's finished. */
export function nextStatus(status: OrderStatus): OrderStatus | null {
  const flow: OrderStatus[] = ["placed", "preparing", "ready", "served"];
  const index = flow.indexOf(status);
  return index >= 0 && index < flow.length - 1 ? (flow[index + 1] ?? null) : null;
}

export function orderLabel(number: number) {
  return `#${String(number).padStart(3, "0")}`;
}

/** Blank-looking letters that aren't format characters but render as nothing (Hangul and Braille fillers). */
const blankFillers = new Set([0x115f, 0x1160, 0x3164, 0xffa0, 0x2800, 0x034f]);
const formatCharacter = /\p{Cf}/u;

/**
 * Control characters and invisible format marks (text-direction overrides, zero-width spaces, soft hyphens, tag
 * characters) that can reverse, hide or blank out a note on the kitchen board. The zero-width joiners that emoji
 * and Indian scripts need are kept.
 */
function isHiddenCharacter(character: string) {
  const code = character.codePointAt(0) ?? 0;
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || blankFillers.has(code)) return true;
  return formatCharacter.test(character) && code !== 0x200c && code !== 0x200d;
}

/** Trims and shortens text typed by a visitor, without control or text-direction characters. */
export function cleanText(value: unknown, max: number) {
  const spaced = String(value ?? "").replace(/\s+/g, " ");
  return Array.from(spaced)
    .filter((character) => !isHiddenCharacter(character))
    .join("")
    .trim()
    .slice(0, max);
}

/**
 * A dish picture: a file shipped with the site under /menu, or an https link. Empty means no picture.
 * The database checks the same rule.
 */
export function parseImageUrl(value: unknown): { ok: true; value: string | null } | { ok: false } {
  const text = String(value ?? "").trim();
  if (!text) return { ok: true, value: null };
  const valid = text.length <= 500 && /^(\/menu\/[a-z0-9-]+\.(svg|png|jpg|jpeg|webp)|https:\/\/[^\s"'<>]+)$/.test(text);
  return valid ? { ok: true, value: text } : { ok: false };
}

export function isHexColor(value: string) {
  return /^#[0-9A-Fa-f]{6}$/.test(value);
}

/** Black or white text, whichever reads better on the restaurant's colour (WCAG relative luminance). */
export function textOn(hex: string) {
  if (!isHexColor(hex)) return "#ffffff";
  const channel = (index: number) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? "#ffffff" : "#111111";
}
