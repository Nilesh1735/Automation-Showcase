import "server-only";
import { metaApp } from "@/lib/connections";
import { currentWorkspace } from "@/lib/workspace";

type MetaApp = Awaited<ReturnType<typeof metaApp>>;

/** How long this instance keeps an app's secrets and verify token between deliveries. */
const keepMs = 30_000;
/** A delivery that doesn't match the copy held reads again, but only when that copy is older than this. */
const recheckMs = 5_000;
/** Enough for every business with a burst going on; a flood of made-up addresses can't fill the memory. */
const mostHeld = 200;

const held = new Map<string, { app: MetaApp; at: number }>();

async function load(workspace: string, now: number) {
  const app = await metaApp();
  if (held.size >= mostHeld) held.clear();
  held.set(workspace, { app, at: now });
  return app;
}

/**
 * The Meta app's webhook values (App Secrets, verify token), kept in this instance for 30 seconds, so a burst of
 * deliveries (or of forged requests) doesn't read and decrypt them from the database every time.
 */
export async function webhookApp(now = Date.now()) {
  const workspace = await currentWorkspace();
  const known = held.get(workspace);
  return known && now - known.at < keepMs ? known.app : load(workspace, now);
}

/**
 * A fresh read after a mismatch, in case the secret or token was just changed in API setup. Returns null when the
 * copy held is under 5 seconds old, so a stream of bad requests reads the database at most once every 5 seconds.
 */
export async function webhookAppAgain(now = Date.now()) {
  const workspace = await currentWorkspace();
  const known = held.get(workspace);
  return known && now - known.at < recheckMs ? null : load(workspace, now);
}

export function forgetWebhookApp() {
  held.clear();
}
