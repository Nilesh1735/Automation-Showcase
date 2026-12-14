import { describe, expect, it } from "vitest";
import { hmacSha256Hex, randomCode, safeEqual } from "@/lib/crypto";

describe("hmacSha256Hex", () => {
  it("matches a known vector", async () => {
    expect(await hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"
    );
  });
});

describe("safeEqual", () => {
  it("compares strings", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});

describe("randomCode", () => {
  it("is always six digits", () => {
    for (let index = 0; index < 200; index += 1) expect(randomCode()).toMatch(/^\d{6}$/);
  });
});
