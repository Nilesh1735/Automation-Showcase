import { hmacSha256Hex, safeEqual } from "@/lib/crypto";

/**
 * Checks Meta's X-Hub-Signature-256 header ("sha256=<hex>"): an HMAC-SHA256 of the raw body with the app secret.
 * Instagram Login apps sign with the Instagram app secret, so every known secret is tried.
 */
export async function verifyMetaSignature(body: string, header: string | null, secrets: string[]) {
  if (!isSignatureHeader(header)) return false;
  const given = header.slice(7).toLowerCase();
  for (const secret of secrets) {
    if (!secret) continue;
    if (safeEqual(await hmacSha256Hex(secret, body), given)) return true;
  }
  return false;
}

/** The shape of Meta's signature header, checked before the body is read or the database is asked anything. */
export function isSignatureHeader(header: string | null): header is string {
  return typeof header === "string" && /^sha256=[0-9a-fA-F]{64}$/.test(header);
}

/** The shape of Meta's verification GET, checked before the database is asked for the verify token. */
export function isVerificationRequest(params: URLSearchParams) {
  const token = params.get("hub.verify_token") ?? "";
  const challenge = params.get("hub.challenge") ?? "";
  return (
    params.get("hub.mode") === "subscribe" && isVerifyToken(token) && challenge.length > 0 && challenge.length <= 200
  );
}

/** A webhook verify token typed in the settings: 6 to 100 visible characters, no spaces (Meta sends it in the URL). */
export const isVerifyToken = (value: string) => /^[\x21-\x7e]{6,100}$/.test(value);

/** The answer to Meta's verification GET: the challenge when the mode and token match, otherwise null. */
export function verificationChallenge(params: URLSearchParams, verifyToken: string) {
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token") ?? "";
  const challenge = params.get("hub.challenge") ?? "";
  if (mode !== "subscribe" || !verifyToken || !challenge || challenge.length > 200) return null;
  return safeEqual(token, verifyToken) ? challenge : null;
}
