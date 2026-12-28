import AxeBuilder from "@axe-core/playwright";
import { appPages, expect, open, test } from "./app";

test.use({ topic: "pages" });

for (const path of appPages.filter((page) => !/[0-9a-f]{8}-/.test(page))) {
  test(`${path} reads well, passes accessibility checks and fits every width`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, path);
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator("main")).not.toContainText(
      /undefined|\bNaN\b|\[object|Invalid Date|didn't load|Something went wrong/
    );
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${path} at ${width}`).toBeLessThanOrEqual(width);
    }
  });
}
