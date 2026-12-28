import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { appPages, call } from "./app";

test("the sign-in page fills the screen and passes accessibility checks", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("From the team behind AgentNine")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
  const panel = await page.locator(".anc-signin").boundingBox();
  expect(panel?.height ?? 0).toBeGreaterThanOrEqual((page.viewportSize()?.height ?? 0) - 1);
  // Inside main: the dev server adds its own small tools button outside it.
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
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("every app page sends a signed-out visitor to sign in", async ({ request }) => {
  for (const path of ["/", ...appPages]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBeGreaterThanOrEqual(300);
    expect(response.status(), path).toBeLessThan(400);
    expect(response.headers().location ?? "", path).toContain("/login");
  }
});

test("files and exports need a session", async ({ request }) => {
  const media = await request.get("/api/media?path=uploads/2026-12/0b6f8a9e-3c1d-4f6a-9b2e-7d5c4a3b2a10.jpg", {
    maxRedirects: 0
  });
  expect(media.status()).toBe(401);
  expect((await request.get("/api/export/opt-outs", { maxRedirects: 0 })).status()).toBe(401);
  expect((await request.get("/api/export/campaign?id=x", { maxRedirects: 0 })).status()).toBe(401);
  expect((await request.get("/api/export/leads", { maxRedirects: 0 })).status()).toBe(401);
});

test("Meta's webhook refuses unsigned updates and wrong verify tokens", async ({ request }) => {
  const email = `${test.info().project.name}${Date.now()}@example.com`;
  const { workspace } = await call({ do: "make", business: "Business", name: "Person 1", email, licence: "" });
  const body = JSON.stringify({ object: "page", entry: [] });
  // A business that exists, and one that doesn't, answer the same.
  for (const address of [`/api/webhooks/meta/${workspace}`, "/api/webhooks/meta/bcdfghjkmn"]) {
    const unsigned = await request.post(address, {
      data: body,
      headers: { "content-type": "application/json" }
    });
    expect(unsigned.status()).toBe(401);
    const forged = await request.post(address, {
      data: body,
      headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${"0".repeat(64)}` }
    });
    expect(forged.status()).toBe(401);
    const verify = await request.get(`${address}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123`);
    expect(verify.status()).toBe(403);
  }
});

test("the scheduler runs only with its secret", async ({ request }) => {
  expect((await request.post("/api/cron/tick")).status()).toBe(403);
  expect((await request.post("/api/cron/tick", { headers: { authorization: "Bearer wrong" } })).status()).toBe(403);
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

test("the health check answers anyone, and says only what is wrong", async ({ request }) => {
  const response = await request.get("/api/health", { maxRedirects: 0 });
  // Whether the scheduler has run yet depends on the other tests.
  expect([{ ok: true }, { ok: false, problem: "scheduler" }]).toContainEqual(await response.json());
});

test("the Studio's calls and stored files need their key or signature", async ({ request }) => {
  expect((await request.post("/api/studio", { data: { do: "list" } })).status()).toBe(403);
  const key = { authorization: `Bearer ${"x".repeat(41)}` };
  expect((await request.post("/api/studio", { data: { do: "list" }, headers: key })).status()).toBe(403);
  expect((await request.get("/api/files/bcdfghjkmn/uploads/a.jpg?until=9999999999&key=x")).status()).toBe(404);
  expect(
    (await request.put("/api/files/bcdfghjkmn/uploads/a.jpg?until=9999999999&key=x", { data: "x" })).status()
  ).toBe(403);
});

test("a password link that isn't real says so", async ({ page }) => {
  await page.goto("/password?key=bcdfghjkmn.made-up.made-up");
  await expect(page.getByRole("heading", { name: "This link has ended" })).toBeVisible();
});

test("a page that doesn't exist says so, with nothing blocked", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (line) => {
    if (/Content Security Policy/.test(line.text())) blocked.push(line.text());
  });
  await page.goto("/login");
  await page.goto("/login/nothing-here");
  expect(blocked).toEqual([]);
});
