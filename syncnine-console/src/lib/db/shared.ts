/** Small things both apps' databases use. The same file in SyncNine and its Console. */

/** Now, written the way every time here is, so times compare as text. */
export const now = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

/** The first `most` characters, never half of one. */
export const left = (value: unknown, most: number) => [...String(value ?? "")].slice(0, most).join("");

/** A moment's date where the business is: "2026-12-27". */
export const dateIn = (timeZone: string, at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export function addDays(date: string, days: number) {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}
