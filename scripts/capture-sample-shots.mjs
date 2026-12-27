// Captures the sample builds' card screenshots (assets/work/sample-*-v1.webp, 1600x1000) from a running copy of the
// site: `npm run dev` (port 3003) or `npm start`. Usage: node scripts/capture-sample-shots.mjs [base URL] [slug...]
// With slugs, only those samples are captured; without, all of them.
// Each sample is put in a typical state first (a short chat, the board, one workflow run) in a fresh browser.
// Recaptured images need a new file name (for example -v2) so old copies aren't served from cache.
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = (process.argv[2] ?? "http://localhost:3003").replace(/\/$/, "");
const only = process.argv.slice(3);
const width = 1440;
const height = 900;
const scale = 1600 / width;

const samples = {
  assistant: async (page) => {
    await page.getByRole("button", { name: "How do I book a visit?" }).click();
    await page.getByRole("button", { name: "How can I pay?" }).click();
  },
  crm: async () => {},
  syncnine: async () => {},
  workflow: async (page) => {
    await page.getByRole("button", { name: "Send the enquiry" }).click();
    await page.getByText("Open the lead pipeline").waitFor({ timeout: 10_000 });
  }
};

const browser = await chromium.launch();
try {
  for (const [slug, prepare] of Object.entries(samples).filter(([slug]) => only.length === 0 || only.includes(slug))) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(`${base}/showcase/${slug}`, { waitUntil: "networkidle" });
    await page.locator(".anc-sample").first().waitFor();
    await prepare(page);
    // Show the sample itself: hide the site header and start the frame at the sample.
    await page.addStyleTag({ content: ".anc-family, .anc-nav, .anc-skip, .anc-cta, nextjs-portal { display: none !important; }" });
    await page.evaluate(() => {
      const section = document.querySelector('section[aria-label^="Try "]');
      if (section) window.scrollTo(0, section.getBoundingClientRect().top + window.scrollY - 8);
    });
    await page.waitForTimeout(300);
    const png = await page.screenshot({ type: "png" });
    // Encode as webp in the browser itself, so no image library is needed.
    const webp = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 1000;
      canvas.getContext("2d").drawImage(image, 0, 0, 1600, 1000);
      return canvas.toDataURL("image/webp", 0.86).split(",")[1];
    }, png.toString("base64"));
    const file = `assets/work/sample-${slug}-v1.webp`;
    writeFileSync(file, Buffer.from(webp, "base64"));
    process.stdout.write(`${file}: ${Math.round(Buffer.from(webp, "base64").length / 1024)} KB\n`);
    await context.close();
  }
} finally {
  await browser.close();
}
