/**
 * Pure billing rules shared by the server, the staff screens and the tests: India's financial year, the totals of a
 * bill that settles several orders, report days in India time and CSV cells. No network, no database. The database
 * functions settle_orders and close_stay make the same sums; these let a screen show them before staff confirm.
 */

const indiaOffsetMs = (5 * 60 + 30) * 60_000;

/** A moment as India's calendar date, "2026-12-19". India has no daylight saving, so a fixed offset is exact. */
export function indiaDate(at: Date) {
  return new Date(at.getTime() + indiaOffsetMs).toISOString().slice(0, 10);
}

/** The financial year (April to March, India time) a moment falls in, as "26-27", matching invoice_fy(). */
export function invoiceFy(at: Date) {
  const india = new Date(at.getTime() + indiaOffsetMs);
  const year = india.getUTCFullYear();
  const start = india.getUTCMonth() >= 3 ? year : year - 1;
  const two = (n: number) => String(n % 100).padStart(2, "0");
  return `${two(start)}-${two(start + 1)}`;
}

/** The start and end of an India calendar day as UTC timestamps, for report queries. Null for a malformed date. */
export function indiaDayRange(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== day) return null;
  return {
    from: new Date(start - indiaOffsetMs).toISOString(),
    to: new Date(start - indiaOffsetMs + 24 * 60 * 60_000).toISOString()
  };
}

/** The highest room price per night, ₹1,00,000, and the most nights on one bill, as the database allows. */
export const maxRoomRatePaise = 10_000_000;
export const maxNights = 365;

/** Nights from check-in to a moment by India calendar dates, at least one, matching stay_nights(). */
export function stayNights(openedAt: string | Date, at: Date) {
  const from = Date.parse(indiaDate(new Date(openedAt)));
  const to = Date.parse(indiaDate(at));
  return Math.max(1, Math.round((to - from) / 86_400_000));
}

/**
 * The room part of a checkout bill: nights at a price, plus tax on it, rounded as close_stay() rounds. The tax is
 * worked out in whole numbers so a half paisa rounds the same way as in the database.
 */
export function roomCharges(nights: number, ratePaise: number, taxPercent: number | string) {
  const charge = nights * ratePaise;
  const hundredths = Math.round(Number(taxPercent) * 100);
  const tax = charge > 0 && Number.isFinite(hundredths) ? Math.round((charge * hundredths) / 10_000) : 0;
  return { nights, rate: ratePaise, charge, tax, total: charge + tax };
}

export type SettleOrder = {
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  tax_percent: number | string | null;
};

export type SettleTotals =
  | { ok: true; subtotal: number; discount: number; tax: number; total: number }
  | { ok: false; error: string };

/**
 * One bill for several orders, with an optional extra discount before tax. Without one, the tax is what each order
 * already charged; with one, tax is worked out again on what is left, which needs every order to share a tax rate.
 */
export function settleTotals(orders: SettleOrder[], extraDiscount = 0): SettleTotals {
  if (orders.length === 0) return { ok: false, error: "Choose the orders to bill." };
  if (!Number.isInteger(extraDiscount) || extraDiscount < 0) return { ok: false, error: "Enter a valid discount." };
  const subtotal = orders.reduce((sum, order) => sum + order.subtotal_paise, 0);
  const orderDiscount = orders.reduce((sum, order) => sum + order.discount_paise, 0);
  let tax = orders.reduce((sum, order) => sum + order.tax_paise, 0);
  const taxable = subtotal - orderDiscount;
  if (extraDiscount > taxable) return { ok: false, error: "The discount is more than the bill." };
  if (extraDiscount > 0) {
    const rates = new Set(orders.map((order) => (order.tax_percent === null ? null : Number(order.tax_percent))));
    const [rate] = [...rates];
    if (rates.size !== 1 || rate === null || rate === undefined || !Number.isFinite(rate))
      return { ok: false, error: "The tax rate changed between these orders, so a discount can't be shared." };
    tax = Math.round(((taxable - extraDiscount) * rate) / 100);
  }
  return { ok: true, subtotal, discount: orderDiscount + extraDiscount, tax, total: taxable - extraDiscount + tax };
}

/**
 * One CSV cell. Text that a spreadsheet would read as a formula (starting with =, +, -, @, a tab or a return) gets a
 * leading apostrophe, so a guest's name can't run in the owner's spreadsheet; quotes, commas and semicolons (the
 * separator in some spreadsheet locales) are quoted.
 */
export function csvCell(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = value.replace(/\r\n|\r/g, "\n");
  if (/^[=+\-@\t\n]/.test(text)) text = `'${text}`;
  return /[",;\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvRow(values: (string | number | null | undefined)[]) {
  return values.map(csvCell).join(",");
}

/** Paise as plain rupees for a spreadsheet, "1234.50". */
export function rupeesCell(paise: number) {
  const whole = Math.round(paise);
  const sign = whole < 0 ? "-" : "";
  const abs = Math.abs(whole);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
