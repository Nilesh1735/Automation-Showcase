import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const appPages = ["/", "/clients", "/clients/0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f", "/payments", "/settings"];

test("the sign-in page fills the screen and passes accessibility checks", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("SyncNine Console")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
  const panel = await page.locator(".anc-signin").boundingBox();
  expect(panel?.height ?? 0).toBeGreaterThanOrEqual((page.viewportSize()?.height ?? 0) - 1);
  for (const control of await page.locator("main").locator("input:visible, button:visible").all()) {
    expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test("no sideways scrolling at 320 wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/login");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("an email nobody has is refused like a wrong password", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("e2e@syncnine.test");
  await page.getByLabel("Password").fill("e2e-not-a-real-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  // Before the owner's first link there's no database to ask.
  await expect(page.getByText(/That email and password don't match\.|Sign-in is busy/)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("every console page sends a signed-out visitor to sign in", async ({ request }) => {
  for (const path of appPages) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBeGreaterThanOrEqual(300);
    expect(response.status(), path).toBeLessThan(400);
    expect(response.headers().location ?? "", path).toContain("/login");
  }
});

test("pay links need their own key, and other paths under /pay need a session", async ({ request }) => {
  const id = "0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f";
  for (const path of [`/pay/${id}`, `/pay/${id}?k=short`, `/pay/${id}/receipt?k=nothex`, "/pay/not-a-uuid?k=x"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    // A malformed key is refused before any database call; anything not shaped like a pay link needs sign-in.
    expect([307, 404], path).toContain(response.status());
  }
  expect((await request.get(`/pay/${id}?k=short`, { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get("/pay/not-a-uuid?k=x", { maxRedirects: 0 })).status()).toBe(307);
});

test("the licence check needs a well-formed key", async ({ request }) => {
  const none = await request.get("/api/licence");
  expect(none.status()).toBe(401);
  expect(none.headers()["cache-control"]).toContain("no-store");
  expect((await request.get("/api/licence", { headers: { authorization: "Bearer snl_short" } })).status()).toBe(401);
  expect((await request.get("/api/licence", { headers: { authorization: "Basic abc" } })).status()).toBe(401);
});

test("server actions from another site are refused", async ({ request }) => {
  const response = await request.post("/login", {
    headers: { "next-action": "0".repeat(42), origin: "https://elsewhere.example" },
    data: "x"
  });
  expect(response.status()).toBe(403);
});

test("pages carry the security headers", async ({ request }) => {
  const headers = (await request.get("/login")).headers();
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("the health check answers anyone", async ({ request }) => {
  const response = await request.get("/api/health", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

test("the Studio's endpoint needs its key", async ({ request }) => {
  const refused = await request.post("/api/studio", { data: { do: "list" } });
  expect(refused.status()).toBe(403);
  expect((await request.post("/api/studio", { headers: { authorization: "Bearer x" }, data: "x" })).status()).toBe(403);
});
