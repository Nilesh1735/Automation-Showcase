import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// By number: "localhost" is tried over IPv6 first, which costs a fifth of a second per connection on Windows.
const port = 3011;
const metaPort = 3021;
const local = `http://127.0.0.1:${metaPort}`;
// This file is read again by each worker, so the folder is made once and handed on.
process.env.E2E_DATA ??= mkdtempSync(join(tmpdir(), "syncnine-e2e-"));

/** The live copy's settings (wrangler.jsonc), with throwaway keys and a stand-in for Meta (e2e/meta.mjs). */
const settings = {
  SITE_URL: `http://127.0.0.1:${port}`,
  SYNCNINE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  CRON_SECRET: "made-for-tests-cron-secret-0000000000000",
  STUDIO_KEY: "made-for-tests-studio-key-0000000000000000",
  META_GRAPH_BASE_URL: local,
  META_IG_GRAPH_BASE_URL: local,
  META_IG_OAUTH_BASE_URL: local,
  META_DIALOG_BASE_URL: local,
  SUBREQUEST_LIMIT: "10000"
};
const vars = Object.entries(settings).map(([name, value]) => `--var ${name}:${value}`);

/**
 * Checks in a real browser, against the app `npm run cf:build` made, in Cloudflare's own runtime on this computer with
 * an empty database and store. E2E_SITE runs them against a copy that is already up.
 */
export default defineConfig({
  testDir: "./e2e",
  // Tests in one file share a business and follow on from each other; the files run side by side.
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_SITE ?? `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    actionTimeout: 10_000
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "phone",
      testMatch: /signed-out/,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }
    }
  ],
  webServer: process.env.E2E_SITE
    ? undefined
    : [
        {
          command: `npx wrangler dev --port ${port} --no-infer-origin-from-routes --test-scheduled --log-level warn --persist-to "${process.env.E2E_DATA}" ${vars.join(" ")}`,
          url: `http://127.0.0.1:${port}/login`,
          reuseExistingServer: false,
          timeout: 120_000
        },
        {
          command: `node e2e/meta.mjs ${metaPort}`,
          url: `${local}/calls`,
          reuseExistingServer: false
        }
      ]
});
