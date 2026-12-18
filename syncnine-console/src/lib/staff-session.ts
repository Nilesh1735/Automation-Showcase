import type { JWK } from "@supabase/supabase-js";

/**
 * Reads the staff session cookie without any call to Supabase Auth. Supabase Auth sees every call from this app as
 * coming from the Worker's one address, so its per-address limits are shared by all staff: an anonymous request with
 * a made-up cookie must never make it refresh a session or look up a user. Used by the proxy and by requireStaff.
 */

type Cookie = { name: string; value: string };
type SigningKey = JWK;
export type SigningKeys = { keys: SigningKey[] };

export type StaffSession =
  /** No session cookie. */
  | { state: "none"; cookies: string[] }
  /** A cookie that can't be a session this project issued: ignored and cleared. */
  | { state: "junk"; cookies: string[] }
  /** Unexpired: can be checked locally against the project's signing keys. */
  | { state: "fresh"; cookies: string[]; kid: string }
  /** Expired or about to: Supabase would refresh it, which is a call to Auth. */
  | { state: "stale"; cookies: string[]; kid: string; token: string };

const maxChunks = 10;
const maxCookieLength = 32_000;
/** supabase-js refreshes a session this close to expiry (EXPIRY_MARGIN_MS, 90 s), plus a little slack. */
const refreshMarginMs = 100_000;
const asymmetric = new Set(["ES256", "RS256", "EdDSA"]);
const base64url = /^[A-Za-z0-9_-]+$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The cookie supabase-js keeps the session in: sb-<project ref>-auth-token, split into .0, .1 ... when long. */
export function sessionCookieName(supabaseUrl: string) {
  return `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
}

function decodeBase64url(text: string) {
  if (!base64url.test(text)) return null;
  try {
    const padded = text
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(text.length / 4) * 4, "=");
    const binary = atob(padded);
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The session cookie's value, joined from its chunks the way @supabase/ssr does, and the cookie names it used. */
function sessionCookie(cookies: Cookie[], name: string) {
  const byName = new Map(cookies.map((cookie) => [cookie.name, cookie.value]));
  const names = cookies
    .map((cookie) => cookie.name)
    .filter((cookieName) => cookieName === name || cookieName.startsWith(`${name}.`));
  const whole = byName.get(name);
  if (whole) return { value: whole, names };
  const chunks: string[] = [];
  for (let index = 0; index < maxChunks; index += 1) {
    const chunk = byName.get(`${name}.${index}`);
    if (!chunk) break;
    chunks.push(chunk);
  }
  return { value: chunks.length > 0 ? chunks.join("") : null, names };
}

/** What the staff session cookie holds, judged without any network call. */
export function readStaffSession(cookies: Cookie[], supabaseUrl: string, now = Date.now()): StaffSession {
  const { value, names } = sessionCookie(cookies, sessionCookieName(supabaseUrl));
  if (names.length === 0) return { state: "none", cookies: names };
  const junk: StaffSession = { state: "junk", cookies: names };
  if (!value || value.length > maxCookieLength) return junk;

  const session = parseJson(value.startsWith("base64-") ? decodeBase64url(value.slice(7)) : value) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_at?: unknown;
  } | null;
  if (!session || typeof session !== "object") return junk;
  const { access_token: token, refresh_token: refresh, expires_at: expiresAt } = session;
  if (typeof token !== "string" || token.length > 8192) return junk;
  if (typeof refresh !== "string" || refresh.length < 8 || refresh.length > 512 || !base64url.test(refresh))
    return junk;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return junk;

  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => base64url.test(part))) return junk;
  const header = parseJson(decodeBase64url(parts[0] ?? "")) as { alg?: unknown; kid?: unknown } | null;
  const claims = parseJson(decodeBase64url(parts[1] ?? "")) as { iss?: unknown; sub?: unknown; exp?: unknown } | null;
  if (!header || !claims || typeof header !== "object" || typeof claims !== "object") return junk;
  if (typeof header.alg !== "string" || !asymmetric.has(header.alg)) return junk;
  if (typeof header.kid !== "string" || header.kid.length > 200) return junk;
  if (typeof claims.iss !== "string" || !claims.iss.endsWith("/auth/v1")) return junk;
  if (typeof claims.sub !== "string" || !uuid.test(claims.sub)) return junk;
  if (typeof claims.exp !== "number") return junk;

  const fresh = expiresAt * 1000 - now > refreshMarginMs && claims.exp * 1000 - now > refreshMarginMs;
  return fresh
    ? { state: "fresh", cookies: names, kid: header.kid }
    : { state: "stale", cookies: names, kid: header.kid, token };
}

function bytesOf(text: string) {
  try {
    const binary = atob(
      text
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(text.length / 4) * 4, "=")
    );
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The WebCrypto settings for each signing algorithm Supabase uses, and the key fields each needs. */
function verifierFor(alg: string, key: JWK) {
  const jwk = key as JsonWebKey;
  if (alg === "ES256" && jwk.kty === "EC" && jwk.crv === "P-256")
    return {
      jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
      importAs: { name: "ECDSA", namedCurve: "P-256" },
      verifyAs: { name: "ECDSA", hash: "SHA-256" }
    };
  if (alg === "RS256" && jwk.kty === "RSA")
    return {
      jwk: { kty: "RSA", n: jwk.n, e: jwk.e },
      importAs: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      verifyAs: { name: "RSASSA-PKCS1-v1_5" }
    };
  if (alg === "EdDSA" && jwk.kty === "OKP" && jwk.crv === "Ed25519")
    return {
      jwk: { kty: "OKP", crv: "Ed25519", x: jwk.x },
      importAs: { name: "Ed25519" },
      verifyAs: { name: "Ed25519" }
    };
  return null;
}

/**
 * Whether an expired session's token was signed by one of the project's keys (its expiry isn't checked). A refresh is
 * a call to Supabase Auth, so a made-up token is turned away here, in memory, before it can cost one.
 */
export async function signedByProject(token: string, keys: SigningKey[]) {
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return false;
  const header = parseJson(decodeBase64url(head)) as { alg?: unknown; kid?: unknown } | null;
  if (!header || typeof header.alg !== "string" || typeof header.kid !== "string") return false;
  const key = keys.find((candidate) => candidate.kid === header.kid);
  const verifier = key ? verifierFor(header.alg, key) : null;
  const bytes = bytesOf(signature);
  if (!verifier || !bytes) return false;
  try {
    const imported = await crypto.subtle.importKey("jwk", verifier.jwk, verifier.importAs, false, ["verify"]);
    return await crypto.subtle.verify(verifier.verifyAs, imported, bytes, new TextEncoder().encode(`${head}.${body}`));
  } catch {
    return false;
  }
}

let cached: { keys: SigningKey[]; at: number } | null = null;
let lastFetch = Number.NEGATIVE_INFINITY;
const keysFreshMs = 10 * 60_000;
/** An unknown key id refetches the key set at most this often, so made-up key ids can't make a call each. */
const refetchGapMs = 5 * 60_000;

/**
 * The project's signing keys, from the public JWKS endpoint, kept for 10 minutes in this instance. Returns them only
 * if they include `kid`; otherwise null, and the session counts as signed out.
 */
export async function signingKeysFor(
  kid: string,
  supabaseUrl: string,
  apiKey: string,
  now = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<SigningKeys | null> {
  const has = (keys: SigningKey[]) => keys.some((key) => key.kid === kid);
  const current = cached;
  if (current && now - current.at < keysFreshMs && has(current.keys)) return { keys: current.keys };
  if (now - lastFetch >= refetchGapMs || (current !== null && has(current.keys))) {
    lastFetch = now;
    try {
      const response = await fetcher(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`, {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(3000)
      });
      const body = response.ok ? ((await response.json()) as { keys?: unknown }) : null;
      if (body && Array.isArray(body.keys)) cached = { keys: body.keys as SigningKey[], at: now };
    } catch {
      // Keep the keys already held, if any.
    }
  }
  return cached && has(cached.keys) ? { keys: cached.keys } : null;
}

export function resetSigningKeys() {
  cached = null;
  lastFetch = Number.NEGATIVE_INFINITY;
}
