import { describe, expect, it } from "vitest";
import { assertEnv, checkEnv, isStrictProduction } from "@/lib/env";

const prod = { CF_PAGES: "1", CF_PAGES_BRANCH: "main" };
const site = "https://automation.agentninestudio.com";

describe("environment check", () => {
  it("lets local, CI and preview builds run without variables", () => {
    expect(checkEnv({})).toEqual([]);
    expect(checkEnv({ CF_PAGES: "1", CF_PAGES_BRANCH: "some-branch" })).toEqual([]);
  });

  it("treats the Cloudflare production branch, or REQUIRE_PRODUCTION_ENV=1, as production", () => {
    expect(isStrictProduction(prod)).toBe(true);
    expect(isStrictProduction({ REQUIRE_PRODUCTION_ENV: "1" })).toBe(true);
    expect(isStrictProduction({ CF_PAGES_BRANCH: "main" })).toBe(false);
  });

  it("requires NEXT_PUBLIC_SITE_URL in production", () => {
    expect(checkEnv(prod).join(" ")).toContain("NEXT_PUBLIC_SITE_URL is missing");
    expect(checkEnv({ ...prod, NEXT_PUBLIC_SITE_URL: site })).toEqual([]);
  });

  it("rejects an http or non-origin site URL", () => {
    expect(checkEnv({ ...prod, NEXT_PUBLIC_SITE_URL: "http://automation.agentninestudio.com" }).join(" ")).toContain("https://");
    expect(checkEnv({ ...prod, NEXT_PUBLIC_SITE_URL: `${site}/home` }).join(" ")).toContain("origin only");
    expect(checkEnv({ NEXT_PUBLIC_SITE_URL: "not a url" }).join(" ")).toContain("isn't a valid URL");
  });

  it("throws one error naming the variable", () => {
    expect(() => assertEnv(prod)).toThrow(/NEXT_PUBLIC_SITE_URL is missing/);
  });
});
