import { hmacSha256Hex } from "@/lib/crypto";

/**
 * A key for one purpose, made from the encryption key, so there's one secret to look after. Changing it signs
 * everyone out and ends every link. Empty when the key isn't set: then nobody gets in.
 */
export async function signingKey(purpose: "session" | "file" | "network") {
  const key = process.env.SYNCNINE_ENCRYPTION_KEY ?? "";
  return key.length < 40 ? "" : hmacSha256Hex(key, `signing|${purpose}`);
}

/** "__Host-" makes browsers refuse the cookie unless it came over https from exactly this address. */
export const liveSessionCookie = "__Host-syncnine";
export const sessionCookie = process.env.NODE_ENV === "production" ? liveSessionCookie : "syncnine";
