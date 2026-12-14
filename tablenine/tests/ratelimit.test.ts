import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ serviceClient: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

const { visitorIp, visitorLimits } = await import("../src/lib/ratelimit");

const from = (values: Record<string, string>) => (name: string) => values[name] ?? null;

describe("visitorIp", () => {
  it("prefers Cloudflare's header", () => {
    expect(visitorIp(from({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1" }))).toBe(
      "203.0.113.9"
    );
  });

  it("falls back to x-real-ip, then the first x-forwarded-for address", () => {
    expect(visitorIp(from({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(visitorIp(from({ "x-forwarded-for": " 198.51.100.2 , 10.0.0.1" }))).toBe("198.51.100.2");
  });

  it("returns null without any address", () => {
    expect(visitorIp(from({}))).toBeNull();
  });
});

describe("visitorLimits", () => {
  it("allow a few codes and orders a minute, with an hourly cap", () => {
    expect(visitorLimits.code).toEqual({ perMinute: 3, perHour: 10 });
    expect(visitorLimits.order.perMinute).toBeLessThan(visitorLimits.order.perHour);
    expect(visitorLimits.sign_in.perMinute).toBe(5);
  });
});
