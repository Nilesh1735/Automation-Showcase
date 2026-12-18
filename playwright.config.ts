import { defineConfig, devices } from "@playwright/test";

const port = 3011;

/**
 * Signed-out checks against the dev server: the sign-in page (layout, accessibility, failing closed), and that every
 * page and endpoint refuses visitors without a session, signature or secret. They need no Supabase project: the
 * values below are throwaway, and Supabase points at a closed local port. Checks of signed-in pages need a Supabase
 * project with the migrations applied (see README, "Testing").
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: `npx next dev --port ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e",
      SUPABASE_SECRET_KEY: "sb_secret_e2e",
      SYNCNINE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      CRON_SECRET: "e2e-cron-secret-that-is-long-enough-000000",
      SITE_URL: `http://localhost:${port}`
    }
  }
});
