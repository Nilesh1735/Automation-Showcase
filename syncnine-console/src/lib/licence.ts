import { payUrl, type SubscriptionStatus } from "@/lib/billing";
import { randomToken } from "@/lib/crypto";

/**
 * A licence key is how a client's SyncNine checks in with the Console. It's made with their SyncNine, which keeps it;
 * the Console keeps only its SHA-256.
 */
export const newLicenceKey = () => `snl_${randomToken(32)}`;

export const isLicenceKey = (value: string) => /^snl_[A-Za-z0-9_-]{43}$/.test(value);

/** The key from an "Authorization: Bearer <key>" header, or "" when it isn't one. */
export function bearerKey(header: string | null) {
  const match = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  return match?.[1] && isLicenceKey(match[1]) ? match[1] : "";
}

const statuses = new Set<SubscriptionStatus>([
  "unpaid",
  "trial",
  "active",
  "due",
  "overdue",
  "expired",
  "paused",
  "cancelled"
]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const keyPattern = /^[0-9a-f]{64}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type LicenceAnswer = {
  status: SubscriptionStatus;
  covered_until: string | null;
  pauses_after: string | null;
  pay_url: string | null;
};

/** What the licence check answers, from the database's licence_status row; null for anything unexpected. */
export function licenceAnswer(row: unknown, site: string): LicenceAnswer | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  if (typeof value.status !== "string" || !statuses.has(value.status as SubscriptionStatus)) return null;
  const date = (input: unknown) => (typeof input === "string" && datePattern.test(input) ? input : null);
  const waiting =
    typeof value.invoice_id === "string" &&
    uuidPattern.test(value.invoice_id) &&
    typeof value.invoice_key === "string" &&
    keyPattern.test(value.invoice_key);
  return {
    status: value.status as SubscriptionStatus,
    covered_until: date(value.covered_until),
    pauses_after: date(value.pauses_after),
    pay_url: waiting ? payUrl(site, value.invoice_id as string, value.invoice_key as string) : null
  };
}
