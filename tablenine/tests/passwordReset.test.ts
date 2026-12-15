import { describe, expect, it } from "vitest";
import { isFreshReset, isPublicAdminPath } from "../src/lib/passwordReset";

describe("isPublicAdminPath", () => {
  it("opens sign-in and the reset pages without a session", () => {
    expect(isPublicAdminPath("/admin/login")).toBe(true);
    expect(isPublicAdminPath("/admin/forgot")).toBe(true);
    expect(isPublicAdminPath("/admin/reset/link")).toBe(true);
  });

  it("keeps every other staff page behind a sign-in", () => {
    expect(isPublicAdminPath("/admin/reset")).toBe(false);
    expect(isPublicAdminPath("/admin/orders")).toBe(false);
    expect(isPublicAdminPath("/admin/forgot/extra")).toBe(false);
    expect(isPublicAdminPath("/admin")).toBe(false);
  });
});

describe("isFreshReset", () => {
  const now = 1_800_000_000;

  it("accepts a reset link used in the last hour", () => {
    expect(isFreshReset([{ method: "recovery", timestamp: now - 60 }], now)).toBe(true);
    expect(isFreshReset([{ method: "otp", timestamp: now - 3600 }], now)).toBe(true);
  });

  it("refuses a password sign-in, an old link and anything malformed", () => {
    expect(isFreshReset([{ method: "password", timestamp: now - 60 }], now)).toBe(false);
    expect(isFreshReset([{ method: "recovery", timestamp: now - 3601 }], now)).toBe(false);
    expect(isFreshReset([{ method: "recovery", timestamp: now + 60 }], now)).toBe(false);
    expect(isFreshReset([{ method: "recovery" }], now)).toBe(false);
    expect(isFreshReset(undefined, now)).toBe(false);
    expect(isFreshReset("recovery", now)).toBe(false);
    expect(isFreshReset([null], now)).toBe(false);
  });
});
