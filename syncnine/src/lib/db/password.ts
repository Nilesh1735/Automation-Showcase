import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Passwords are kept as scrypt hashes, which take real time and memory to guess: "scrypt$<N>$<r>$<p>$<salt>$<hash>".
 * Hashed inside the database, so a hash never leaves it.
 */
const strength = { N: 16_384, r: 8, p: 5 };

function hash(password: string, salt: Buffer, { N, r, p }: typeof strength) {
  return scryptSync(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
}

export function hashPassword(password: string) {
  if (typeof password !== "string" || password.length < 10 || password.length > 200)
    throw new Error("A password has 10 to 200 characters.");
  const salt = randomBytes(16);
  const { N, r, p } = strength;
  return ["scrypt", N, r, p, salt.toString("base64url"), hash(password, salt, strength).toString("base64url")].join(
    "$"
  );
}

export function passwordMatches(password: string, stored: string) {
  const [kind, N, r, p, salt = "", saved = ""] = stored.split("$");
  if (kind !== "scrypt") return false;
  const expected = Buffer.from(saved, "base64url");
  const cost = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = hash(password.slice(0, 200), Buffer.from(salt, "base64url"), cost);
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

/** A hash no password matches, for checking someone who has none. */
export const unknownPassword = `scrypt$${strength.N}$${strength.r}$${strength.p}$${"A".repeat(22)}$${"A".repeat(43)}`;
