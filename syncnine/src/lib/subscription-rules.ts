/** Pure rules for the copy's subscription: reading the console's answer and what to show. Tested without a server. */

export type SubscriptionStatus = "unpaid" | "trial" | "active" | "due" | "overdue" | "expired" | "paused" | "cancelled";

export type Subscription = {
  status: SubscriptionStatus;
  covered_until: string | null;
  pauses_after: string | null;
  pay_url: string;
};

const statuses = new Set<string>(["unpaid", "trial", "active", "due", "overdue", "expired", "paused", "cancelled"]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** Not paid yet, expired after the grace days, paused or cancelled by the Studio: sending stops. */
export function stopsSending(status: SubscriptionStatus) {
  return status === "unpaid" || status === "expired" || status === "paused" || status === "cancelled";
}

/**
 * The console's answer from /api/licence, or null for anything unexpected. A pay link is kept only when it points at
 * the console's own pay pages, so a bad answer can't put another site's link in front of the team.
 */
export function readLicenceAnswer(body: unknown, consoleUrl: string): Subscription | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (typeof value.status !== "string" || !statuses.has(value.status)) return null;
  const date = (input: unknown) => (typeof input === "string" && datePattern.test(input) ? input : null);
  const payPrefix = `${consoleUrl}/pay/`;
  const payUrl =
    typeof value.pay_url === "string" &&
    value.pay_url.startsWith(payPrefix) &&
    value.pay_url.length <= 500 &&
    /^[0-9a-f-]{36}\?k=[0-9a-f]{64}$/.test(value.pay_url.slice(payPrefix.length))
      ? value.pay_url
      : "";
  return {
    status: value.status as SubscriptionStatus,
    covered_until: date(value.covered_until),
    pauses_after: date(value.pauses_after),
    pay_url: payUrl
  };
}

/** "2027-01-31" → "31 January". Business dates are calendar days, so they're read in UTC. */
export function dayLabel(value: string | null, withYear = false) {
  if (!value || !datePattern.test(value)) return "";
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {})
  });
}

const nextDay = (value: string) => new Date(Date.parse(`${value}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The banner for owners and admins when payment is due or overdue, or null. */
export function renewalBanner(subscription: Subscription | null) {
  if (!subscription) return null;
  const { status, covered_until, pauses_after } = subscription;
  if (status === "due" && covered_until) return `Your SyncNine plan renews on ${dayLabel(nextDay(covered_until))}.`;
  if (status === "overdue")
    return pauses_after
      ? `Your SyncNine payment is overdue. Sending pauses after ${dayLabel(pauses_after)}.`
      : "Your SyncNine payment is overdue.";
  return null;
}

/** The paused page's heading and line, for a status that stops sending. */
export function pausedText(status: SubscriptionStatus) {
  if (status === "cancelled")
    return {
      title: "This SyncNine subscription has ended",
      text: "Sending, campaigns, automation rules and posting are stopped. Messages coming in are still saved."
    };
  if (status === "unpaid")
    return {
      title: "SyncNine starts once the first payment is made",
      text: "Sending, campaigns, automation rules and posting start once the subscription is paid. Messages coming in are already saved."
    };
  return {
    title: "SyncNine is paused",
    text: "The subscription needs renewing. Sending, campaigns, automation rules and posting are stopped until it's paid. Messages coming in are still saved, and everything starts again once it's paid."
  };
}
