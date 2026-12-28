import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// By number: "localhost" is tried over IPv6 first, which costs a fifth of a second per connection on Windows.
const site = "http://127.0.0.1:3012";
const syncnine = "http://127.0.0.1:3013";
// This file is read again by each worker, so the folder is made once and handed on.
process.env.E2E_DATA ??= mkdtempSync(join(tmpdir(), "syncnine-console-e2e-"));

/** One app as `npm run cf:build` made it, in Cloudflare's own runtime on this computer, with an empty database. */
function app(name: string, address: string, settings: Record<string, string>) {
  const vars = Object.entries({ SITE_URL: address, ...settings }).map(([key, value]) => `--var ${key}:${value}`);
  const data = join(process.env.E2E_DATA ?? "", name);
  return {
    command: `npx wrangler dev --port ${new URL(address).port} --no-infer-origin-from-routes --log-level warn --persist-to "${data}" ${vars.join(" ")}`,
    cwd: join(__dirname, "..", name),
    url: `${address}/login`,
    reuseExistingServer: false,
    timeout: 120_000
  };
}
const STUDIO_KEY = "made-for-tests-studio-key-0000000000000000";

/** Checks in a real browser, with the Console and the SyncNine it sells side by side. Both need `npm run cf:build`. */
export default defineConfig({
  testDir: "./e2e",
  // The tests in one file follow on from each other; the files run side by side.
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: site, trace: "retain-on-failure", actionTimeout: 10_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "phone",
      testMatch: /signed-out/,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }
    }
  ],
  webServer: [
    app("syncnine-console", site, { STUDIO_KEY, SYNCNINE_URL: syncnine }),
    app("syncnine", syncnine, {
      STUDIO_KEY,
      CONSOLE_URL: site,
      SYNCNINE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      CRON_SECRET: "made-for-tests-cron-secret-0000000000000"
    })
  ]
});
