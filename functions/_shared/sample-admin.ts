/**
 * Sign-in for the sample admins (/showcase/<sample build>/admin), run as Cloudflare Pages Functions.
 * Ported from the Websites Showcase (Nilesh1735/ECOM, apps/web/functions).
 *
 * The ID and password live only in the Pages project's encrypted variables (SAMPLE_ADMIN_ID, SAMPLE_ADMIN_PASSWORD)
 * and are shared with a prospect on a call. They are checked here, never sent to the browser, and never logged.
 * A valid sign-in sets an httpOnly, secure, sameSite cookie; the admin panel is served only with a valid cookie
 * (functions/_middleware.ts). The sample admins show sample data only.
 */

export type Env = Record<string, string | undefined>;
export type Context = { request: Request; env: Env; next: () => Promise<Response> };

export const cookieName = "sample_admin_session";
const sessionSeconds = 8 * 60 * 60;
const maxFailures = 5;
const failureWindowSeconds = 15 * 60;
const encoder = new TextEncoder();

/** Shortest password the sign-in accepts. With a shorter one set, sign-in stays off rather than run weak. */
export const minPasswordLength = 16;
/** Longest ID or password the sign-in will compare, and the largest form body it will read. */
export const maxFieldLength = 256;
export const maxBodyBytes = 4096;

/**
 * True when a state-changing request comes from this site's own pages. Browsers send Origin on every POST (and
 * Sec-Fetch-Site on modern ones); a request from another site is refused, so no other page can sign a visitor in or out.
 */
export function isSameOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  if (origin) return origin === new URL(request.url).origin;
  const site = request.headers.get("Sec-Fetch-Site");
  return !site || site === "same-origin" || site === "none";
}

/** The form body, or null when it is missing, too large or not a form. */
export async function readSmallForm(request: Request) {
  if (Number(request.headers.get("Content-Length") ?? 0) > maxBodyBytes) return null;
  return request.formData().catch(() => null);
}

function credentials(env: Env) {
  const id = env.SAMPLE_ADMIN_ID?.trim() ?? "";
  const password = env.SAMPLE_ADMIN_PASSWORD ?? "";
  return id && password.length >= minPasswordLength ? { id, password } : null;
}

function toBase64Url(bytes: ArrayBuffer) {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

/** Compares two strings in constant time by comparing their SHA-256 digests byte by byte. */
async function sameText(a: string, b: string) {
  const [left, right] = await Promise.all([sha256(a), sha256(b)]);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return difference === 0;
}

/** The signing key changes whenever the ID or password changes, which signs everyone out. */
async function sign(expiresAt: number, id: string, password: string) {
  const keyBytes = await sha256(`sample-admin-session\u0000${id}\u0000${password}`);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(String(expiresAt))));
}

function readCookie(request: Request, name: string) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

/** True when the request carries a valid, unexpired sample admin session. */
export async function hasSession(request: Request, env: Env) {
  const creds = credentials(env);
  if (!creds) return false;
  const [expiresText, signature] = readCookie(request, cookieName).split(".");
  const expiresAt = Number(expiresText);
  if (!signature || !Number.isFinite(expiresAt) || expiresAt < Date.now() / 1000) return false;
  return sameText(signature, await sign(expiresAt, creds.id, creds.password));
}

// Wrong attempts per visitor address. With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, the count is
// shared by every Cloudflare location; without them it is kept in this worker's memory, which is only a brake.
const memory = new Map<string, { count: number; resetAt: number }>();

async function upstash(env: Env, commands: (string | number)[][]) {
  const response = await fetch(`${env.UPSTASH_REDIS_REST_URL}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands)
  });
  if (!response.ok) throw new Error("Upstash request failed");
  return (await response.json()) as { result: unknown }[];
}

const hasUpstash = (env: Env) => Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);

async function failureCount(env: Env, key: string) {
  if (hasUpstash(env)) {
    const [get] = await upstash(env, [["GET", key]]);
    return Number(get?.result ?? 0);
  }
  const entry = memory.get(key);
  if (!entry || entry.resetAt < Date.now()) return 0;
  return entry.count;
}

async function recordFailure(env: Env, key: string) {
  if (hasUpstash(env)) {
    await upstash(env, [
      ["INCR", key],
      ["EXPIRE", key, failureWindowSeconds, "NX"]
    ]);
    return;
  }
  const entry = memory.get(key);
  if (!entry || entry.resetAt < Date.now()) memory.set(key, { count: 1, resetAt: Date.now() + failureWindowSeconds * 1000 });
  else entry.count += 1;
  if (memory.size > 5000) memory.delete(memory.keys().next().value as string);
}

async function clearFailures(env: Env, key: string) {
  if (hasUpstash(env)) await upstash(env, [["DEL", key]]);
  else memory.delete(key);
}

export type SignInResult = { ok: true; cookie: string } | { ok: false; message: string };

/** Checks the ID and password and, when they match, returns the session cookie to set. */
export async function signIn(request: Request, env: Env, id: string, password: string): Promise<SignInResult> {
  const creds = credentials(env);
  if (!creds) return { ok: false, message: "Sign-in isn't available right now. Ask us on WhatsApp." };

  const visitor = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
  // Keyed to a hash of the address, so the raw IP is never stored.
  const key = `sample-admin:failures:${toBase64Url((await sha256(`sample-admin-visitor\u0000${visitor}`)).buffer as ArrayBuffer)}`;
  if ((await failureCount(env, key)) >= maxFailures) {
    return { ok: false, message: "Too many wrong tries. Try again in 15 minutes, or ask us on WhatsApp." };
  }

  if (id.length > maxFieldLength || password.length > maxFieldLength) {
    await recordFailure(env, key);
    return { ok: false, message: "That ID or password isn't right. Check the details we gave you." };
  }

  // Compare both fields every time so a wrong ID and a wrong password take the same time.
  const [idMatches, passwordMatches] = await Promise.all([
    sameText(id.trim().toLowerCase(), creds.id.toLowerCase()),
    sameText(password, creds.password)
  ]);
  if (!idMatches || !passwordMatches) {
    await recordFailure(env, key);
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { ok: false, message: "That ID or password isn't right. Check the details we gave you." };
  }

  await clearFailures(env, key);
  const expiresAt = Math.floor(Date.now() / 1000) + sessionSeconds;
  const value = `${expiresAt}.${await sign(expiresAt, creds.id, creds.password)}`;
  return { ok: true, cookie: `${cookieName}=${value}; Path=/showcase; Max-Age=${sessionSeconds}; HttpOnly; Secure; SameSite=Lax` };
}

export const clearedCookie = `${cookieName}=; Path=/showcase; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** The sample builds that have a sample admin: the same catalogue the site uses. */
export { isSampleSlug } from "../../lib/sample-builds";
