import { hmacSha256Hex } from "@/lib/crypto";

/**
 * A key for one purpose, made from the Studio's key, so there's one secret to look after. Changing it signs everyone
 * out and ends every link. Empty when the key isn't set: then nobody gets in.
 */
export async function signingKey(purpose: "session" | "network") {
  const key = process.env.STUDIO_KEY ?? "";
  return key.length < 32 ? "" : hmacSha256Hex(key, `console signing|${purpose}`);
}

/** "__Host-" makes browsers refuse the cookie unless it came over https from exactly this address. */
export const sessionCookie = process.env.NODE_ENV === "production" ? "__Host-syncnine-console" : "syncnine-console";

/** The Console has one database. This is its name, also in cookies and backups. */
export const databaseName = "console";
