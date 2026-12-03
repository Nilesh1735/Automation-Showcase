/**
 * Helpers shared by the three sample builds. Pure and browser-safe: no storage, no network.
 * The samples are for one made-up home-repair and AC service business, with neutral names (Customer 1, Lead 004).
 */

/** The made-up business's service zones. The workflow's default rules serve all but the West zone. */
export const zones = ["North zone", "South zone", "East zone", "Central zone", "West zone"] as const;

let counter = 0;

/** A short id that is unique within this browser session. */
export function makeId(prefix: string) {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** The local calendar date as YYYY-MM-DD. */
export function dateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number) {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  return dateString(new Date(year, month - 1, day + days));
}

export function minutesAgo(now: Date, minutes: number) {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

/** "3 Dec" for a YYYY-MM-DD date. */
export function shortDate(date: string) {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** "3 Dec, 4:05 pm" for an ISO time. */
export function shortDateTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
}

/** "4:05 pm" for an ISO time. */
export function shortTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/** Keeps a whole number inside a range, for settings typed into number fields. */
export function clampWhole(value: unknown, min: number, max: number, fallback: number) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Trims and shortens text typed by a visitor, so stored samples stay small. */
export function cleanText(value: unknown, max = 300) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
