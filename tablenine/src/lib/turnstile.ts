import "server-only";
import { headers } from "next/headers";

/**
 * Cloudflare Turnstile on "Send code", "Place order" and staff sign-in. On only when both TURNSTILE_SITE_KEY and
 * TURNSTILE_SECRET_KEY are set; without them nothing changes. The token is checked with Cloudflare before any
 * database work.
 */

/** The widget's action name: one widget on the guest's order sheet serves "Send code" and "Place order". */
export type TurnstileAction = "diner" | "sign_in";

const verifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const timeoutMs = 3000;
/** Cloudflare's documented maximum token length. */
const maxTokenLength = 2048;

export function turnstileKeys() {
  const siteKey = process.env.TURNSTILE_SITE_KEY;
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  return siteKey && secretKey ? { siteKey, secretKey } : null;
}

/** The public site key for the widget, or null when Turnstile is off. */
export function turnstileSiteKey() {
  return turnstileKeys()?.siteKey ?? null;
}

/** What a page passes to the widget (src/components/Turnstile.tsx): the site key and this request's CSP nonce. */
export async function turnstileWidget() {
  const siteKey = turnstileSiteKey();
  if (!siteKey) return null;
  return { siteKey, nonce: (await headers()).get("x-nonce") ?? "" };
}

/** The live site's host from SITE_URL, so a token solved on another site is refused. Unset in local runs. */
function expectedHost() {
  try {
    return process.env.SITE_URL ? new URL(process.env.SITE_URL).hostname : null;
  } catch {
    return null;
  }
}

/** "unavailable" means Cloudflare didn't answer in time or at all; the caller decides whether that blocks. */
export async function verifyTurnstile(
  token: unknown,
  action: TurnstileAction,
  ip: string | null
): Promise<"ok" | "refused" | "unavailable"> {
  const keys = turnstileKeys();
  if (!keys) return "ok";
  if (typeof token !== "string" || token.length === 0 || token.length > maxTokenLength) return "refused";
  const body = new URLSearchParams({ secret: keys.secretKey, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch(verifyUrl, { method: "POST", body, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return "unavailable";
    const result = (await response.json()) as { success?: unknown; action?: unknown; hostname?: unknown };
    if (result.success !== true) return "refused";
    const host = expectedHost();
    if (host && result.hostname !== host) return "refused";
    return result.action === undefined || result.action === action ? "ok" : "refused";
  } catch {
    return "unavailable";
  }
}

/**
 * The message to show when the check fails, or null to carry on. `failOpen` lets the request through when Cloudflare
 * doesn't answer (orders, so a Turnstile outage doesn't stop a restaurant); codes and sign-in are refused.
 */
export async function turnstileRefusal(
  token: unknown,
  action: TurnstileAction,
  ip: string | null,
  failOpen: boolean
): Promise<string | null> {
  const outcome = await verifyTurnstile(token, action, ip);
  if (outcome === "ok") return null;
  if (outcome === "unavailable") {
    console.error(`TableNine: Turnstile didn't answer for ${action}; ${failOpen ? "let through" : "refused"}.`);
    return failOpen ? null : "The security check isn't answering. Please try again in a minute.";
  }
  return "The security check didn't pass. Please try again.";
}
