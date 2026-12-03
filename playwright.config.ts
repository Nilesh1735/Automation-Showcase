import { defineConfig, devices } from "@playwright/test";

const port = 3003;

/**
 * End-to-end and accessibility tests against the static export, served the way Cloudflare Pages serves it:
 * `npm start` runs `wrangler pages dev` on out/ with the Pages Functions, _headers and _redirects.
 * Run `npm run build` first. `npm run test:e2e` starts the server, or reuses one already running locally.
 * The sample admin sign-in tests read local test values from .dev.vars (see README); without it they're skipped.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure"
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: "npm run start",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  }
});
