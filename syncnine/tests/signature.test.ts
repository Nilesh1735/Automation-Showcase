import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isVerifyToken, verificationChallenge, verifyMetaSignature } from "@/lib/meta/signature";

const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
const sign = (secret: string, text = body) => `sha256=${createHmac("sha256", secret).update(text).digest("hex")}`;

describe("verifyMetaSignature", () => {
  it("accepts the app secret's signature", async () => {
    expect(await verifyMetaSignature(body, sign("app-secret"), ["app-secret"])).toBe(true);
  });
  it("accepts the Instagram app secret too", async () => {
    expect(await verifyMetaSignature(body, sign("ig-secret"), ["app-secret", "ig-secret"])).toBe(true);
  });
  it("refuses a wrong secret, a changed body, a missing or malformed header", async () => {
    expect(await verifyMetaSignature(body, sign("other"), ["app-secret"])).toBe(false);
    expect(await verifyMetaSignature(`${body} `, sign("app-secret"), ["app-secret"])).toBe(false);
    expect(await verifyMetaSignature(body, null, ["app-secret"])).toBe(false);
    expect(await verifyMetaSignature(body, "sha1=abc", ["app-secret"])).toBe(false);
    expect(await verifyMetaSignature(body, sign("app-secret"), [""])).toBe(false);
  });
});

describe("verificationChallenge", () => {
  const params = (mode: string, token: string, challenge = "1158201444") =>
    new URLSearchParams({ "hub.mode": mode, "hub.verify_token": token, "hub.challenge": challenge });
  it("answers the challenge when the token matches", () => {
    expect(verificationChallenge(params("subscribe", "token-1"), "token-1")).toBe("1158201444");
  });
  it("refuses a wrong token, mode or an unset token", () => {
    expect(verificationChallenge(params("subscribe", "nope"), "token-1")).toBeNull();
    expect(verificationChallenge(params("other", "token-1"), "token-1")).toBeNull();
    expect(verificationChallenge(params("subscribe", ""), "")).toBeNull();
  });
});

describe("isVerifyToken", () => {
  it("takes 6 to 100 visible characters without spaces", () => {
    expect(isVerifyToken("111111")).toBe(true);
    expect(isVerifyToken("my-token_2027.ok")).toBe(true);
    expect(isVerifyToken("12345")).toBe(false);
    expect(isVerifyToken("has space")).toBe(false);
    expect(isVerifyToken("x".repeat(101))).toBe(false);
  });
});
