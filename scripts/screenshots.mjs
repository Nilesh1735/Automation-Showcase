// Full-page screenshots of every public page at 1440 and 390 wide, into screenshots/. Needs `npm start` running.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3003";
const out = process.env.SHOTS_DIR ?? "screenshots";
const pages = {
  home: "/",
  "ai-assistants": "/ai-assistants",
  crm: "/crm",
  "workflow-automation": "/workflow-automation",
  "sample-assistant": "/showcase/assistant",
  "sample-crm": "/showcase/crm",
  "sample-workflow": "/showcase/workflow",
  "sample-admin-sign-in": "/showcase/crm/admin",
  "not-found": "/no-such-page"
};
const widths = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [device, viewport] of Object.entries(widths)) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const page = await context.newPage();
  for (const [name, path] of Object.entries(pages)) {
    await page.goto(base + path, { waitUntil: "networkidle" });
    // Load lazy images too, then wait until every image has decoded.
    await page.evaluate(async () => {
      for (const image of document.images) image.loading = "eager";
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    });
    await page.screenshot({ path: `${out}/${name}-${device}.png`, fullPage: true });
    process.stdout.write(`${out}/${name}-${device}.png\n`);
  }
  await context.close();
}
await browser.close();
