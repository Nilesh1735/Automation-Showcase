import { readFileSync } from "node:fs";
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
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)"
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

  it("cap server action bodies well under the 1 MB default", async () => {
    vi.resetModules();
    const { default: nextConfig } = await import("../next.config");
    expect(nextConfig.experimental?.serverActions?.bodySizeLimit).toBe("64kb");
  });
});

describe("public/_headers", () => {
  const rules = new Map<string, Record<string, string>>();
  let current = "";
  for (const line of readFileSync(new URL("../public/_headers", import.meta.url), "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = line.trim();
      rules.set(current, {});
    } else {
      const [key = "", ...value] = line.trim().split(":");
      (rules.get(current) ?? {})[key.trim()] = value.join(":").trim();
    }
  }

  it("caches build files for a year, as they are named by their content", () => {
    expect(rules.get("/_next/static/*")?.["Cache-Control"]).toBe("public, max-age=31536000, immutable");
  });

  it("gives every static folder the security headers the Worker gives pages", async () => {
    const pages = await headersFor(undefined);
    for (const [path, headers] of rules) {
      for (const key of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy"]) {
        expect(headers[key], `${path} ${key}`).toBe(pages[key]);
      }
    }
    for (const path of ["/menu/*", "/brand/*", "/favicon.ico"])
      expect(rules.get(path)?.["X-Frame-Options"]).toBe("DENY");
  });

  it("never names a page path, so pages keep the proxy's headers", () => {
    for (const path of rules.keys()) expect(path).toMatch(/^\/(_next\/static|menu|brand)\/\*$|^\/favicon\.ico$/);
  });
});
