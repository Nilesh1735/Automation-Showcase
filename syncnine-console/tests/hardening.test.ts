import type { JWK } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Check, memoryGate, resetLocalHits, takeHits } from "@/lib/limiter";
import { signedByProject } from "@/lib/staff-session";

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function signedToken(alg: "ES256" | "RS256" | "EdDSA", kid = "key-1") {
  const params =
    alg === "ES256"
      ? { generate: { name: "ECDSA", namedCurve: "P-256" }, sign: { name: "ECDSA", hash: "SHA-256" } }
      : alg === "RS256"
        ? {
            generate: {
              name: "RSASSA-PKCS1-v1_5",
              modulusLength: 2048,
              publicExponent: new Uint8Array([1, 0, 1]),
              hash: "SHA-256"
            },
            sign: { name: "RSASSA-PKCS1-v1_5" }
          }
        : { generate: { name: "Ed25519" }, sign: { name: "Ed25519" } };
  const pair = (await crypto.subtle.generateKey(params.generate, true, ["sign", "verify"])) as CryptoKeyPair;
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { ...exported, kty: exported.kty ?? "", kid, alg, use: "sig", key_ops: ["verify"] } as JWK;
  const head = b64({ alg, kid, typ: "JWT" });
  const body = b64({
    iss: "https://abcdefgh.supabase.co/auth/v1",
    sub: "8f14e45f-ceea-4e7a-9d3b-2c5f2b1e0a11",
    exp: 1
  });
  const signature = new Uint8Array(
    await crypto.subtle.sign(params.sign, pair.privateKey, new TextEncoder().encode(`${head}.${body}`))
  );
  return { token: `${head}.${body}.${Buffer.from(signature).toString("base64url")}`, jwk, head, body };
}

describe("expired sessions are checked before a refresh", () => {
  for (const alg of ["ES256", "RS256", "EdDSA"] as const) {
    it(`accepts a ${alg} token the project signed, even though it has expired`, async () => {
      const { token, jwk } = await signedToken(alg);
      expect(await signedByProject(token, [jwk])).toBe(true);
    });
  }

  it("turns away made-up and altered tokens", async () => {
    const { token, jwk, head, body } = await signedToken("ES256");
    const other = await signedToken("ES256");
    expect(await signedByProject(`${head}.${body}.c2ln`, [jwk])).toBe(false);
    expect(await signedByProject(`${head}.${b64({ sub: "someone-else" })}.${token.split(".")[2]}`, [jwk])).toBe(false);
    expect(await signedByProject(token, [other.jwk])).toBe(false);
    expect(await signedByProject(token, [{ ...jwk, kid: "key-2" }])).toBe(false);
    expect(await signedByProject(`${b64({ alg: "none", kid: "key-1" })}.${body}.`, [jwk])).toBe(false);
    expect(await signedByProject(`${b64({ alg: "HS256", kid: "key-1" })}.${body}.${token.split(".")[2]}`, [jwk])).toBe(
      false
    );
    expect(await signedByProject("not-a-token", [jwk])).toBe(false);
  });
});

describe("the limiter's memory gate", () => {
  const check: Check = { scope: "network", visitor: "v1", limit: { perMinute: 3, perHour: 20 } };
  const client = () => ({ rpc: vi.fn(async () => ({ data: { ok: true, ids: [1] }, error: null })) });
  const minute = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);

  beforeEach(() => resetLocalHits());

  it("stops a flood from one network before it reaches the database", async () => {
    const db = client();
    for (let index = 0; index < 3; index += 1)
      expect((await takeHits(db, "sign_in", [check], minute + index)).ok).toBe(true);
    const refused = await takeHits(db, "sign_in", [check], minute + 30_000);
    expect(refused).toEqual({ ok: false, scope: "network", retryAfterSeconds: 30 });
    for (let index = 0; index < 50; index += 1) await takeHits(db, "sign_in", [check], minute + 31_000);
    expect(db.rpc).toHaveBeenCalledTimes(3);
  });

  it("lets the network try again the next minute, and counts each network and kind apart", async () => {
    const db = client();
    for (let index = 0; index < 4; index += 1) await takeHits(db, "sign_in", [check], minute);
    expect((await takeHits(db, "sign_in", [check], minute + 60_000)).ok).toBe(true);
    expect((await takeHits(db, "refresh", [check], minute)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [{ ...check, visitor: "v2" }], minute)).ok).toBe(true);
  });

  it("gives back sign-ins that worked, so a team can sign in together from one place", async () => {
    const db = client();
    for (let index = 0; index < 8; index += 1) {
      const pass = await takeHits(db, "sign_in", [check], minute + index);
      expect(pass.ok).toBe(true);
      if (pass.ok) await pass.release();
    }
    for (let index = 0; index < 2; index += 1) await takeHits(db, "sign_in", [check], minute + 20);
    expect((await takeHits(db, "sign_in", [check], minute + 21)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [check], minute + 22)).ok).toBe(false);
  });
});

describe("the memory gate on public lookups", () => {
  beforeEach(() => resetLocalHits());

  it("refuses a network after its limit for the rest of the minute, then lets it in again", () => {
    const minute = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);
    for (let index = 0; index < 3; index += 1) expect(memoryGate("licence", "203.0.113.9", 3, minute)).toBe(true);
    expect(memoryGate("licence", "203.0.113.9", 3, minute + 59_000)).toBe(false);
    expect(memoryGate("licence", "203.0.113.10", 3, minute)).toBe(true);
    expect(memoryGate("pay_page", "203.0.113.9", 3, minute)).toBe(true);
    expect(memoryGate("licence", "203.0.113.9", 3, minute + 60_000)).toBe(true);
  });

  it("counts an IPv6 visitor by its /64, so changing the last part doesn't help", () => {
    expect(memoryGate("licence", "2001:db8:1:2::1", 1)).toBe(true);
    expect(memoryGate("licence", "2001:db8:1:2::ffff", 1)).toBe(false);
  });
});
