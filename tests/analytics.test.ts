import { describe, expect, it } from "vitest";
import { readAnalyticsConfig } from "@/lib/analytics";
import { contentSecurityPolicy } from "@/scripts/cloudflare-routes.mjs";

describe("analytics", () => {
  it("stays off without IDs, or with malformed ones", () => {
    expect(readAnalyticsConfig({})).toEqual({ gaId: null, pixelId: null, enabled: false });
    expect(readAnalyticsConfig({ ga: "UA-123", pixel: "12ab" }).enabled).toBe(false);
    expect(readAnalyticsConfig({ ga: "G-ABC');alert(1)//" }).gaId).toBeNull();
  });

  it("accepts a GA4 measurement ID and a Meta Pixel ID", () => {
    expect(readAnalyticsConfig({ ga: " G-YXMJEKZQT9 ", pixel: "1559581562669092" })).toEqual({
      gaId: "G-YXMJEKZQT9",
      pixelId: "1559581562669092",
      enabled: true
    });
  });

  it("allows the trackers' hosts in the security policy only when their IDs are set", () => {
    const plain = contentSecurityPolicy({});
    expect(plain).not.toMatch(/googletagmanager|facebook/);
    expect(plain).toContain("connect-src 'self';");

    const tracked = contentSecurityPolicy({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-YXMJEKZQT9", NEXT_PUBLIC_META_PIXEL_ID: "1559581562669092" });
    expect(tracked).toContain("script-src 'self' 'unsafe-inline' https://*.googletagmanager.com https://connect.facebook.net");
    expect(tracked).toContain("https://*.google-analytics.com https://*.analytics.google.com");
    expect(tracked).toContain("frame-ancestors 'none'");
  });
});
