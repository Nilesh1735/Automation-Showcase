import { afterEach, describe, expect, it, vi } from "vitest";

async function headersFor(frameAncestors?: string, source = "/:path*") {
  vi.resetModules();
  if (frameAncestors === undefined) vi.stubEnv("FRAME_ANCESTORS", "");
  else vi.stubEnv("FRAME_ANCESTORS", frameAncestors);
  const { default: nextConfig } = await import("../next.config");
  const rules = (await nextConfig.headers?.()) ?? [];
  const rule = rules.find((entry) => entry.source === source);
  return Object.fromEntries((rule?.headers ?? []).map(({ key, value }) => [key, value]));
}

const ICONS = "/:file(favicon\\.ico|icon\\.svg|apple-icon\\.png)";
const MENU_IMAGES = "/menu/:file([^/]+\\.svg)";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("security headers", () => {
  it("are sent on every route without a policy that would replace the proxy's", async () => {
    const headers = await headersFor("https://automation.agentninestudio.com");
    expect(headers).toEqual({
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
    });
  });

  it("refuse frames by default on the files the proxy skips", async () => {
    for (const source of [ICONS, MENU_IMAGES]) {
      expect(await headersFor(undefined, source)).toEqual({ "X-Frame-Options": "DENY" });
    }
  });

  it("let only the listed https sites show TableNine in a frame", async () => {
    const headers = await headersFor(
      "https://automation.agentninestudio.com http://bad.example javascript:x",
      MENU_IMAGES
    );
    expect(headers["X-Frame-Options"]).toBeUndefined();
    expect(headers["Content-Security-Policy"]).toBe("frame-ancestors 'self' https://automation.agentninestudio.com");
    vi.resetModules();
    const { default: nextConfig } = await import("../next.config");
    expect(nextConfig.env?.TABLENINE_FRAME_ANCESTORS).toBe("https://automation.agentninestudio.com");
  });

  it("never let the staff portal be framed", async () => {
    const headers = await headersFor("https://automation.agentninestudio.com", "/admin/:path*");
    expect(headers).toEqual({ "X-Frame-Options": "DENY" });
  });

  it("do not announce Next.js", async () => {
    vi.resetModules();
    const { default: nextConfig } = await import("../next.config");
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
