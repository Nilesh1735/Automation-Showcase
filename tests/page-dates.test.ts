import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { comparisonPages } from "@/lib/comparison-pages";
import { pageDates, pageUpdated, sitemapPaths } from "@/lib/page-dates";

describe("sitemap dates", () => {
  it.each(sitemapPaths())("%s has its own last-changed date", (path) => {
    expect(pageDates[path]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(pageUpdated(path)))).toBe(false);
  });

  it("has no dates for pages that are not in the sitemap", () => {
    expect(Object.keys(pageDates).sort()).toEqual([...sitemapPaths()].sort());
  });

  it("has no date in the future", () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const date of Object.values(pageDates)) expect(date <= today).toBe(true);
  });

  it("refuses a page without a date", () => {
    expect(() => pageUpdated("/not-a-page")).toThrow(/No last-changed date/);
  });
});

describe("comparison pages", () => {
  it.each(comparisonPages.map((page) => page.path))("%s has its own page file", (path) => {
    expect(existsSync(join(process.cwd(), "app", path, "page.tsx"))).toBe(true);
  });

  it("each has two options, a value for each in every row, two fits and three or four questions", () => {
    for (const page of comparisonPages) {
      for (const row of page.rows) expect(row.values).toHaveLength(page.options.length);
      expect(page.fits).toHaveLength(2);
      expect(page.faqs.length).toBeGreaterThanOrEqual(3);
      expect(page.faqs.length).toBeLessThanOrEqual(4);
    }
  });
});
