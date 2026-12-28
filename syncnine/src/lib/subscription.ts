import "server-only";
import { serviceClient } from "@/lib/db/server";
import { consoleUrl } from "@/lib/env";
import { addLog } from "@/lib/logs";
import { readLicenceAnswer, type Subscription, stopsSending } from "@/lib/subscription-rules";
import { currentWorkspace } from "@/lib/workspace";

/**
 * A workspace sold as a subscription has a licence, saved when the Console makes it. It checks in with the Console
 * every hour and keeps the answer in the subscription row. A workspace without one (the Studio's own) never checks
 * and never pauses.
 */
const remembered = new Map<string, { at: number; value: Subscription | null }>();

/**
 * The last answer, or null for a workspace that doesn't check in or when it can't be read (which never pauses
 * anyone). Sends read it often, so it's kept for 30 seconds; pages ask for a fresh read.
 */
export async function readSubscription(fresh = false): Promise<Subscription | null> {
  if (!consoleUrl()) return null;
  const workspace = await currentWorkspace();
  const known = remembered.get(workspace);
  if (!fresh && known && Date.now() - known.at < 30_000) return known.value;
  const { data, error } = await serviceClient()
    .from("subscription")
    .select("status, covered_until, pauses_after, pay_url, licence")
    .maybeSingle();
  let value: Subscription | null = null;
  if (!error && data?.licence) {
    const { licence: _, ...answer } = data;
    value = answer as Subscription;
  }
  remembered.set(workspace, { at: Date.now(), value });
  return value;
}

/** Whether sending, campaigns, rules and posting are stopped right now. */
export async function sendingPaused() {
  const subscription = await readSubscription();
  return subscription ? stopsSending(subscription.status) : false;
}

export const pausedMessage = "Sending is paused until the SyncNine subscription is renewed.";

/**
 * Asks the console for this workspace's status, at most once every 55 minutes (the scheduler calls it every minute, so a
 * missed check is retried within the hour), or right away when `early`, after a payment or a pause. When the console
 * can't be reached or refuses, the last answer stays.
 */
export async function checkLicence(now = new Date(), { early = false } = {}) {
  if (!consoleUrl()) return "off";
  const db = serviceClient();
  const { data: row } = await db.from("subscription").select("licence, tried_at").maybeSingle();
  if (!row) return "failed";
  if (!row.licence) return "off";
  if (!early && row.tried_at && now.getTime() - Date.parse(row.tried_at) < 55 * 60_000) return "waiting";
  await db.from("subscription").update({ tried_at: now.toISOString() }).eq("id", true);
  const base = consoleUrl();
  let problem = "";
  let answer: Subscription | null = null;
  try {
    const response = await fetch(`${base}/api/licence`, {
      headers: { Authorization: `Bearer ${row.licence}`, Accept: "application/json" },
      cache: "no-store",
      // Cloudflare Workers refuse the "error" redirect mode; a redirect counts as a failed check below.
      redirect: "manual",
      signal: AbortSignal.timeout(10_000)
    });
    if (response.status === 401) problem = "The SyncNine Console didn't accept this workspace's licence.";
    else if (!response.ok) problem = `The SyncNine Console answered with status ${response.status}.`;
    else {
      answer = readLicenceAnswer(await response.json().catch(() => null), base);
      if (!answer) problem = "The SyncNine Console's answer wasn't readable.";
    }
  } catch {
    problem = "Couldn't reach the SyncNine Console.";
  }
  if (!answer) {
    await db.from("subscription").update({ problem }).eq("id", true);
    await addLog("system", `Subscription check failed: ${problem} The last known status stays.`, { level: "error" });
    return "failed";
  }
  await db
    .from("subscription")
    .update({ ...answer, checked_at: now.toISOString(), problem: "" })
    .eq("id", true);
  remembered.delete(await currentWorkspace());
  return answer.status;
}
