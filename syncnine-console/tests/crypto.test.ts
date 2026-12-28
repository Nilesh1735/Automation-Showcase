import { describe, expect, it } from "vitest";
import { randomToken, safeEqual, seal, unseal } from "@/lib/crypto";

const key = Buffer.alloc(32, 7).toString("base64");
const otherKey = Buffer.alloc(32, 8).toString("base64");

describe("seal and unseal", () => {
  it("opens what it sealed", async () => {
    const sealed = await seal({ token: "EAAG-test" }, key, "whatsapp");
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    expect(sealed).not.toContain("EAAG-test");
    expect(await unseal(sealed, key, "whatsapp")).toEqual({ token: "EAAG-test" });
  });
  it("refuses the wrong key, the wrong connection or changed text", async () => {
    const sealed = await seal({ token: "EAAG-test" }, key, "whatsapp");
    expect(await unseal(sealed, otherKey, "whatsapp")).toBeNull();
    expect(await unseal(sealed, key, "facebook")).toBeNull();
    const at = sealed.lastIndexOf(".") + 1;
    const changed = `${sealed.slice(0, at)}${sealed[at] === "A" ? "B" : "A"}${sealed.slice(at + 1)}`;
    expect(await unseal(changed, key, "whatsapp")).toBeNull();
    expect(await unseal("plain text", key, "whatsapp")).toBeNull();
  });
  it("refuses a key that isn't 32 bytes", async () => {
    await expect(seal("x", Buffer.alloc(16).toString("base64"), "whatsapp")).rejects.toThrow("32 random bytes");
  });
  it("makes random tokens and compares safely", () => {
    const token = randomToken(24);
    expect(token).toMatch(/^[\w-]{32}$/);
    expect(randomToken(24)).not.toBe(token);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
