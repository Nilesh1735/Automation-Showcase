import "server-only";
import { metaApp } from "@/lib/connections";

type MetaApp = Awaited<ReturnType<typeof metaApp>>;

/** How long this instance keeps the app's secrets and verify token between deliveries. */
const keepMs = 30_000;
/** A delivery that doesn't match the copy held reads again, but only when that copy is older than this. */
const recheckMs = 5_000;

let held: { app: MetaApp; at: number } | null = null;

async function load(now: number) {
  const app = await metaApp();
  held = { app, at: now };
  return app;
}

/**
 * The Meta app's webhook values (App Secrets, verify token), kept in this instance for 30 seconds, so a burst of
 * deliveries (or of forged requests) doesn't read and decrypt them from the database every time.
 */
export async function webhookApp(now = Date.now()) {
  return held && now - held.at < keepMs ? held.app : load(now);
}

/**
 * A fresh read after a mismatch, in case the secret or token was just changed in API setup. Returns null when the
 * copy held is under 5 seconds old, so a stream of bad requests reads the database at most once every 5 seconds.
 */
export async function webhookAppAgain(now = Date.now()) {
  return held && now - held.at < recheckMs ? null : load(now);
}

export function forgetWebhookApp() {
  held = null;
}
