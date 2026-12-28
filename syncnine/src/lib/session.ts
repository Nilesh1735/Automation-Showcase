import { hmacSha256Hex, randomToken, safeEqual, sha256Hex } from "@/lib/crypto";

/**
 * The sign-in cookie: "<database>.<token>.<signature>". The signature lets the proxy turn made-up cookies away
 * without asking the database, and proves which database to ask. The database keeps only the token's SHA-256 and has
 * the last word (who_is in src/lib/db/accounts.ts). One-time links for choosing a password work the same way.
 * The same file in SyncNine and its Console.
 */
export type Signed = { database: string; id: string };
type Purpose = "session" | "link";

/** A year. The database ends a session sooner: after 30 days without a visit. */
export const cookieSeconds = 365 * 24 * 60 * 60;

const shape = /^([a-z0-9]{1,40})\.([A-Za-z0-9_-]{43})\.([0-9a-f]{64})$/;

const signature = (secret: string, purpose: Purpose, database: string, token: string) =>
  hmacSha256Hex(secret, `${purpose}|${database}|${token}`);

/** A new token: `value` for the cookie or link, `id` for the database. */
export async function newSigned(secret: string, purpose: Purpose, database: string) {
  const token = randomToken(32);
  const value = `${database}.${token}.${await signature(secret, purpose, database, token)}`;
  return { value, id: await sha256Hex(token) };
}

/** What a cookie or link holds, or null when this app didn't make it. */
export async function readSigned(
  secret: string,
  purpose: Purpose,
  value: string | null | undefined
): Promise<Signed | null> {
  const [, database = "", token = "", given = ""] = shape.exec(value ?? "") ?? [];
  if (!secret || !database) return null;
  if (!safeEqual(given, await signature(secret, purpose, database, token))) return null;
  return { database, id: await sha256Hex(token) };
}
