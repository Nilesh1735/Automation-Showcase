import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

/**
 * End-to-end tests against the static export served by `wrangler pages dev` (npm start), with the Pages Functions.
 * The public pages come from sitemap.xml, so these tests follow the data file without importing it
 * (lib/showcase.ts is server-only). The sample admin sign-in uses the local test values in .dev.vars
 * (never committed; CI writes random ones), read here and never printed.
 */

const knownPublicPaths = [
  "/",
  "/ai-assistants",
  "/crm",
  "/crm/existing-or-custom-crm",
  "/workflow-automation",
  "/showcase/assistant",
  "/showcase/crm",
  "/showcase/syncnine",
  "/showcase/workflow"
];
const samplePaths = ["/showcase/assistant", "/showcase/crm", "/showcase/syncnine", "/showcase/workflow"];
const sampleSlugs = ["assistant", "crm", "syncnine", "workflow"];
const sampleStorageKeys = [
  "automation-showcase:assistant:v1",
  "automation-showcase:crm:v1",
  "automation-showcase:syncnine:v1",
  "automation-showcase:workflow:v1"
];

function devVars() {
  const file = join(process.cwd(), ".dev.vars");
  if (!existsSync(file)) return null;
  const values = Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()])
  );
  return values.SAMPLE_ADMIN_ID && values.SAMPLE_ADMIN_PASSWORD
    ? { id: values.SAMPLE_ADMIN_ID, password: values.SAMPLE_ADMIN_PASSWORD }
    : null;
}

async function sitemapPaths(request: APIRequestContext) {
  const xml = await (await request.get("/sitemap.xml")).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1] ?? "").pathname);
}

function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

function filesIn(dir: string, match: (file: string) => boolean): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...filesIn(full, match));
    else if (match(full)) found.push(full);
  }
  return found;
}

async function signIn(page: Page, slug: string) {
  const creds = devVars();
  test.skip(!creds, "No .dev.vars: write local test values to run the sign-in tests (see README).");
  if (!creds) return;
  await page.goto(`/showcase/${slug}/admin`);
  // Already signed in (the cookie covers every sample admin): the sign-in page goes straight to the panel.
  if (page.url().endsWith("/admin/panel")) return;
  await page.getByLabel("Admin ID").fill(creds.id);
  await page.getByLabel("Password").fill(creds.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/showcase/${slug}/admin/panel$`));
}

test.describe("public pages", () => {
  test("the sitemap lists exactly the public pages", async ({ request }) => {
    expect((await sitemapPaths(request)).sort()).toEqual([...knownPublicPaths].sort());
  });

  for (const path of knownPublicPaths) {
    test(`${path} renders with one h1, its own metadata and no console errors`, async ({ page }) => {
      const errors = watchConsole(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page).toHaveTitle(/\| AgentNine Studio$/);
      expect(await page.locator('meta[name="description"]').getAttribute("content")).toBeTruthy();
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(new URL(canonical ?? "").pathname).toBe(path);
      for (const property of ["og:title", "og:description", "og:url", "og:image", "og:site_name", "og:type"]) {
        expect(await page.locator(`meta[property="${property}"]`).first().getAttribute("content"), property).toBeTruthy();
      }
      expect(await page.locator('meta[property="og:image"]').first().getAttribute("content")).toMatch(/opengraph-image/);
      expect(await page.locator('meta[name="twitter:card"]').getAttribute("content")).toBe("summary_large_image");
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
      const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(jsonLd.length).toBeGreaterThan(0);
      for (const block of jsonLd) expect(JSON.stringify(JSON.parse(block))).not.toMatch(/aggregateRating|"review"|"offers"|"price"/i);
      for (const image of await page.locator("main img").all()) expect(await image.getAttribute("alt")).toBeTruthy();
      await page.waitForLoadState("networkidle");
      expect(errors).toEqual([]);
    });

    test(`${path} has no accessibility violations`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
        .analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(", ")}`)).toEqual(
        []
      );
    });

    test(`${path} never scrolls sideways at 320px`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test(`${path} keeps visitor-facing words clean`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const html = await page.content();
      // biome-ignore lint/performance/useDomNodeTextContent: only text a visitor can see, not script contents.
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(/\bdemo/i);
      expect(text).not.toMatch(/lorem/i);
      expect(html).not.toMatch(/services arm/i);
      expect(text).not.toContain("—");
      expect(text).not.toMatch(/coming soon/i);
      expect(text).not.toMatch(/₹|\brs\.?\s?\d/i);
    });
  }

  test("every page title is unique", async ({ page }) => {
    const titles = new Set<string>();
    for (const path of knownPublicPaths) {
      await page.goto(path);
      titles.add(await page.title());
    }
    expect(titles.size).toBe(knownPublicPaths.length);
  });
});

test.describe("cards and links", () => {
  test("home shows the three sections in order, with a card for each public build", async ({ page }) => {
    await page.goto("/");
    const headings = await page.locator("main section[id] h2").allTextContents();
    expect(headings.slice(0, 3)).toEqual(["AI assistants", "CRM and lead follow-up", "Workflow automation"]);
    for (const [name, label] of [
      ["LumanGuide", "Our own site"],
      ["OmniCrew AI", "Our own site"],
      ["TableNine", "Our own site"],
      ["Service chat assistant", "Sample build"],
      ["Lead pipeline", "Sample build"],
      ["SyncNine", "Sample build"],
      ["Enquiry workflow", "Sample build"]
    ] as const) {
      const card = page.locator("article", { has: page.getByRole("heading", { level: 3, name }) });
      await expect(card.locator(".anc-label")).toHaveText(label);
      await expect(card.getByRole("link", { name: /Try it live/ })).toBeVisible();
    }
  });

  test("outside tools open in a new tab with an arrow; sample builds open here without one", async ({ page }) => {
    await page.goto("/");
    const omnicrew = page.getByRole("link", { name: "Try it live OmniCrew AI (opens in a new tab)" });
    await expect(omnicrew).toHaveAttribute("href", "https://omnicrew-ai.vercel.app/");
    await expect(omnicrew.locator("svg")).toHaveCount(1);
    const sample = page.getByRole("link", { name: "Try it live Lead pipeline" });
    await expect(sample).toHaveAttribute("href", "/showcase/crm");
    await expect(sample).not.toHaveAttribute("target", "_blank");
    await expect(sample.locator("svg")).toHaveCount(0);
    await sample.click();
    await expect(page).toHaveURL(/\/showcase\/crm$/);
    await expect(page.getByRole("heading", { level: 1, name: "Lead pipeline" })).toBeVisible();
  });

  test("LumanGuide keeps Try it live and says a sign-in is needed", async ({ page }) => {
    for (const path of ["/", "/ai-assistants"]) {
      await page.goto(path);
      const card = page.locator("article", { has: page.getByRole("heading", { name: "LumanGuide" }) });
      await expect(card.getByRole("link", { name: /Try it live LumanGuide/ })).toHaveAttribute(
        "href",
        "https://lumanguide-app.streamlit.app/"
      );
      await expect(card.getByText("Sign-in needed.")).toBeVisible();
      await expect(card.getByRole("link", { name: /Ask us on WhatsApp for access/ })).toHaveAttribute("href", /wa\.me\/918887522416/);
    }
  });

  test("every external link opens in a new tab safely and says so", async ({ page }) => {
    for (const path of knownPublicPaths) {
      await page.goto(path);
      const links = await page.locator('a[target="_blank"]').all();
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(await link.getAttribute("rel")).toBe("noopener noreferrer");
        const name = (await link.getAttribute("aria-label")) ?? (await link.textContent()) ?? "";
        expect(name).toContain("opens in a new tab");
      }
    }
  });

  test("the service bar and footer link to the Studio, both showcases and the services", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByRole("navigation", { name: "AgentNine Studio services" });
    await expect(bar.getByRole("link", { name: "Websites & stores" })).toHaveAttribute("href", "https://websites.agentninestudio.com");
    await expect(bar.getByRole("link", { name: "AI & automation" })).toHaveAttribute("aria-current", "page");
    const footer = page.locator("footer");
    await expect(footer.getByText("Automation builds by AgentNine Studio, ready to try live.")).toBeVisible();
    await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "https://agentninestudio.com/terms");
    await expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "https://agentninestudio.com/privacy");
  });

  test("each sample page starts with the notice and links to its sample admin", async ({ page }) => {
    for (const path of samplePaths) {
      await page.goto(path);
      const notice = page.getByRole("complementary", { name: "About this sample build" });
      await expect(notice).toContainText("Sample build by AgentNine Studio · The conversations and records aren't real");
      await expect(notice.getByRole("link", { name: "See its sample admin" })).toHaveAttribute("href", `${path}/admin`);
    }
  });
});

test.describe("sample builds", () => {
  test("the assistant answers from approved answers and hands over to the team", async ({ page }) => {
    await page.goto("/showcase/assistant");
    await page.getByRole("button", { name: "How can I pay?" }).click();
    await expect(page.getByRole("list", { name: "Chat messages" })).toContainText("You can pay by UPI, card or cash");
    await page.getByLabel("Your message").fill("Do you install solar panels on the roof?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("With the team", { exact: true })).toBeVisible();
    await expect(page.getByText("I don't have an approved answer for that.", { exact: false })).toBeVisible();
    await expect(page.getByRole("group", { name: "Quick replies" })).toHaveCount(0);
    // The chat is kept in this browser.
    await page.reload();
    await expect(page.getByText("With the team", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Start a new chat" }).click();
    await expect(page.getByText("Assistant answering")).toBeVisible();
  });

  test("the pipeline moves leads with buttons, adds leads and clears follow-ups", async ({ page }) => {
    await page.goto("/showcase/crm");
    const contacted = page.locator("section", { has: page.getByRole("heading", { name: /^Contacted/ }) });
    await page.getByRole("button", { name: "Move to Contacted (Lead 001)" }).click();
    await expect(contacted.getByRole("heading", { name: /Lead 001/ })).toBeVisible();
    await page.getByLabel("What they need").fill("Fan installation");
    await page.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByText("Lead 009 added to New.")).toBeVisible();
    const followUps = page.locator("section", { has: page.getByRole("heading", { name: "Follow-ups" }) });
    const before = await followUps.getByRole("button", { name: /Mark done \(follow-up for/ }).count();
    await followUps
      .getByRole("button", { name: /Mark done \(follow-up for/ })
      .first()
      .click();
    await expect(followUps.getByRole("button", { name: /Mark done \(follow-up for/ })).toHaveCount(before - 1);
    await page.getByRole("button", { name: "Reset the sample" }).click();
    await page.getByRole("button", { name: "Reset now" }).click();
    await expect(page.getByRole("heading", { name: /Lead 009/ })).toHaveCount(0);
  });

  test("SyncNine replies, runs an auto-reply rule and posts to both accounts", async ({ page }) => {
    await page.goto("/showcase/syncnine");
    const main = page.locator(".anc-social-main");
    await expect(main.getByRole("heading", { level: 2, name: "Live chat" })).toBeVisible();

    await page.getByLabel("Reply to Customer 1").fill("A technician will call after 4 pm.");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("list", { name: "Messages with Customer 1" })).toContainText("A technician will call after 4 pm.");

    await page.getByText("Write as Customer 1").click();
    await page.getByLabel("Message from Customer 1").fill("What are your hours?");
    await page.getByRole("button", { name: "Send as Customer 1" }).click();
    await expect(page.getByText("Rule Opening hours replied.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Messages with Customer 1" })).toContainText("We're open Monday to Saturday");

    // On phones and tablets the channel menu folds behind a Menu button.
    const menu = page.locator(".anc-social-menu");
    if (await menu.isVisible()) await menu.click();
    await page.getByRole("list", { name: "Cross-post", exact: true }).getByRole("button", { name: "Cross-post" }).click();
    await expect(main.getByRole("heading", { level: 2, name: "Cross-post" })).toBeVisible();
    await page.getByRole("radio", { name: "Photo" }).check();
    await page.getByLabel("Caption").fill("Monsoon check-ups are open.");
    await page.getByRole("button", { name: "Post now to 2 accounts" }).click();
    await expect(main.locator(".anc-feedback.is-error")).toContainText("Publish posts");

    await page.getByRole("button", { name: "Fix it in Facebook settings" }).click();
    await expect(main.getByRole("heading", { level: 2, name: "Connect and settings" })).toBeVisible();
    await page.getByRole("button", { name: "Ask for the missing permissions" }).click();
    await expect(main.getByText("Publish posts: granted")).toBeAttached();

    await page.getByRole("button", { name: "Reset the sample" }).click();
    await page.getByRole("button", { name: "Reset now" }).click();
    await expect(main.getByText("Publish posts: missing")).toBeAttached();
  });

  test("SyncNine saves a lead, moves it and invites a brand to a post", async ({ page }) => {
    await page.goto("/showcase/syncnine");
    const main = page.locator(".anc-social-main");
    await expect(main.getByRole("heading", { level: 2, name: "Live chat" })).toBeVisible();
    // On phones and tablets the channel menu folds behind a Menu button.
    const menu = page.locator(".anc-social-menu");
    const open = async (group: string, item: string) => {
      if (await menu.isVisible()) await menu.click();
      await page.getByRole("list", { name: group, exact: true }).getByRole("button", { name: item, exact: true }).click();
      await expect(main.getByRole("heading", { level: 2, name: item, exact: true })).toBeFocused();
    };

    await open("Leads", "Leads");
    const column = (stage: string) => main.getByRole("region", { name: new RegExp(`^${stage}`) });
    await expect(column("New")).not.toContainText("Customer 7");
    await page.getByRole("button", { name: "Send it" }).click();
    await expect(page.getByText("Customer 7 is a new lead")).toBeVisible();
    await expect(column("New")).toContainText("Customer 7");

    await column("New").getByRole("listitem").filter({ hasText: "Customer 7" }).getByRole("button", { name: /^Open/ }).click();
    await expect(main.getByRole("heading", { level: 2, name: "Customer 7" })).toBeFocused();
    await page.getByLabel("Stage").selectOption({ label: "Lost" });
    await page.getByLabel("Why was it lost?").fill("Chose another day");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "All leads" }).click();
    await expect(column("Lost")).toContainText("Chose another day");

    await open("Leads", "Follow-ups");
    await expect(main.getByRole("region", { name: /^Overdue/ })).toContainText("Lead 004");
    await main
      .getByRole("region", { name: /^Overdue/ })
      .getByRole("button", { name: /^Done/ })
      .click();
    await expect(main.getByRole("region", { name: "Overdue (0)" })).toContainText("Nothing overdue");

    await open("Leads", "Lead settings");
    await expect(main.getByRole("img", { name: /QR code/ })).toHaveCount(2);

    await open("Instagram", "Brand collabs");
    await page.getByLabel("Caption").fill("Two brands, one check-up.");
    await page.getByLabel("Invite collaborators").fill("@sample_brand_5");
    await page.getByRole("button", { name: "Post now", exact: true }).click();
    const sent = main.getByRole("region", { name: "Invites you sent" });
    await expect(sent).toContainText("@sample_brand_5: waiting for an answer");
    await sent.getByRole("button", { name: "Accept as @sample_brand_5" }).click();
    await expect(sent).toContainText("@sample_brand_5: accepted");
  });

  test("the workflow runs step by step and its lead lands in the pipeline", async ({ page }) => {
    await page.goto("/showcase/workflow");
    await page.getByRole("button", { name: "Send the enquiry" }).click();
    await expect(page.getByText("Open the lead pipeline")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".anc-step.is-done")).toHaveCount(4);
    await page.getByRole("link", { name: "Open the lead pipeline" }).click();
    await expect(page.getByRole("heading", { name: /Lead 009/ })).toBeVisible();

    await page.goto("/showcase/workflow");
    await page.getByLabel("Area").selectOption("West zone");
    await page.getByRole("button", { name: "Send the enquiry" }).click();
    await expect(page.locator(".anc-step.is-stopped")).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(".anc-step.is-skipped")).toHaveCount(2, { timeout: 10_000 });
  });

  test("sample data stays in the browser under the showcase's own keys only", async ({ page, context }) => {
    for (const path of samplePaths) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    const keys = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
    expect(keys.sort()).toEqual([...sampleStorageKeys].sort());
    expect(await context.cookies()).toEqual([]);
  });

  test("the listing pages store nothing and set no cookies", async ({ page, context }) => {
    for (const path of ["/", "/ai-assistants", "/crm", "/workflow-automation"]) await page.goto(path);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect(await context.cookies()).toEqual([]);
  });

  test("a sample works when the browser blocks storage", async ({ browser }) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("blocked");
        }
      });
    });
    const page = await context.newPage();
    await page.goto("/showcase/assistant");
    await expect(page.getByText("Your browser isn't letting this page save", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "When are you open?" }).click();
    await expect(page.getByRole("list", { name: "Chat messages" })).toContainText("Monday to Saturday");
    await context.close();
  });
});

test.describe("sample admin", () => {
  test("a sign-in pressed before the page is ready keeps the details out of the address", async ({ page }) => {
    await page.route("**/_next/static/**/*.js*", async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    // Answered here, so it doesn't count as a wrong try for the other tests.
    await page.route("**/api/sample-admin/sign-in", (route) =>
      route.fulfill({ status: 401, json: { ok: false, message: "That ID or password isn't right." } })
    );
    // The page has arrived and its scripts haven't.
    await page.goto("/showcase/crm/admin", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Admin ID").fill("someone");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByLabel("Password").press("Enter");
    await expect(page.locator(".anc-signin-error")).toHaveText("That ID or password isn't right.", { timeout: 15_000 });
    await expect(page).toHaveURL(/\/showcase\/crm\/admin$/);
  });

  test("the sign-in page says to use the details we gave you, with a WhatsApp link", async ({ page }) => {
    await page.goto("/showcase/assistant/admin");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to the Service chat assistant sample admin");
    await expect(page.getByText("Sign in with the details we gave you.", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ask us on WhatsApp/ })).toHaveAttribute("href", /wa\.me\/918887522416/);
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toMatch(/noindex/);
  });

  test("the panel, its page data and prefetch files can't be opened without signing in", async ({ request }) => {
    for (const slug of sampleSlugs) {
      for (const path of [
        `/showcase/${slug}/admin/panel`,
        `/showcase/${slug}/admin/panel.txt`,
        `/showcase/${slug}/admin/panel/__next._full.txt`,
        `/showcase/${slug}/admin/panel/__next.showcase.$d$slug.admin.panel.__PAGE__.txt`,
        // The static file server also answers these with the panel, so the guard must catch them too.
        `/showcase/${slug}/admin/Panel`,
        `/Showcase/${slug}/admin/panel`,
        `/showcase//${slug}/admin/panel`,
        `/showcase/${slug}/admin//panel`,
        `/showcase/${slug}/admin/%70anel`
      ]) {
        const response = await request.get(path, { maxRedirects: 0 });
        expect(response.status(), path).toBe(302);
        expect(response.headers().location).toBe(`/showcase/${slug}/admin`);
      }
    }
  });

  test("sign-in and sign-out refuse requests from other sites", async ({ request }) => {
    for (const path of ["/api/sample-admin/sign-in", "/api/sample-admin/sign-out"]) {
      const response = await request.post(path, {
        form: { slug: "crm", username: "someone", password: "not-the-password-at-all" },
        headers: { Origin: "https://elsewhere.example" },
        maxRedirects: 0
      });
      expect(response.status(), path).toBe(403);
      expect(response.headers()["set-cookie"]).toBeUndefined();
    }
  });

  test("the third-party notices list the packages and the font, linked from every footer", async ({ page, request }) => {
    const notices = await request.get("/third-party-notices.txt");
    expect(notices.status()).toBe(200);
    const text = await notices.text();
    for (const name of ["Schibsted Grotesk font", "SIL Open Font License", "next@", "react@", "lucide-react@", "belong to their"])
      expect(text).toContain(name);
    await page.goto("/");
    await expect(page.locator("footer").getByRole("link", { name: "Third-party notices" })).toHaveAttribute(
      "href",
      "/third-party-notices.txt"
    );
  });

  test("wrong details are refused with a plain message", async ({ page }) => {
    await page.goto("/showcase/crm/admin");
    await page.getByLabel("Admin ID").fill("not-the-id");
    await page.getByLabel("Password").fill("not-the-password-at-all");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator(".anc-signin-error")).toHaveText(/isn't right|isn't available|Too many wrong tries/);
    await expect(page).toHaveURL(/\/showcase\/crm\/admin$/);
  });

  test("signing in opens the panel with a secure session cookie, and signing out closes it", async ({ page, context }) => {
    await signIn(page, "assistant");
    const cookie = (await context.cookies()).find((item) => item.name === "sample_admin_session");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");
    expect(cookie?.path).toBe("/showcase");
    expect((cookie?.expires ?? 0) - Date.now() / 1000).toBeGreaterThan(7.9 * 3600);
    await expect(page.getByRole("heading", { level: 1, name: "Service chat assistant admin" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Inbox" })).toHaveAttribute("aria-selected", "true");
    // Already signed in: the sign-in page goes straight to the panel.
    await page.goto("/showcase/assistant/admin");
    await expect(page).toHaveURL(/\/admin\/panel$/);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/showcase\/assistant\/admin$/);
    await page.goto("/showcase/assistant/admin/panel");
    await expect(page).toHaveURL(/\/showcase\/assistant\/admin$/);
  });

  test("admin edits change the sample: an approved answer, then a workflow rule", async ({ page }) => {
    await signIn(page, "assistant");
    await page.getByRole("tab", { name: "Answers" }).click();
    await page.getByLabel("Question", { exact: true }).last().fill("Do you give a warranty?");
    await page.getByLabel("Approved answer").last().fill("Repairs come with a written note of the work done.");
    await page.getByLabel("Phrases, separated by commas").fill("warranty, guarantee");
    await page.getByRole("button", { name: "Add answer" }).click();
    await page.goto("/showcase/assistant");
    await page.getByLabel("Your message").fill("Is there a guarantee?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("list", { name: "Chat messages" })).toContainText("written note of the work done");

    await signIn(page, "workflow");
    await page.getByRole("checkbox", { name: "North zone" }).uncheck();
    await page.getByRole("button", { name: "Save rules" }).click();
    await page.goto("/showcase/workflow");
    await page.getByRole("button", { name: "Send the enquiry" }).click();
    await expect(page.locator(".anc-step.is-stopped")).toHaveCount(1, { timeout: 10_000 });
  });

  for (const slug of sampleSlugs) {
    test(`the ${slug} admin has no accessibility violations and fits 320px`, async ({ page }) => {
      await signIn(page, slug);
      for (const tab of await page.getByRole("tab").all()) {
        await tab.click();
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
          .analyze();
        expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(", ")}`)).toEqual(
          []
        );
      }
      await page.setViewportSize({ width: 320, height: 720 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("the sign-in page has no accessibility violations", async ({ page }) => {
    await page.goto("/showcase/workflow/admin");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});

test.describe("hidden and missing pages", () => {
  test("unknown sample builds are 404s with the showcase design", async ({ page }) => {
    const response = await page.goto("/showcase/not-a-sample");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "We couldn't find that page." })).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();
  });

  test("no unlisted entry names reach the public pages", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    const unlisted = [...robots.matchAll(/^Disallow: (\/showcase\/[a-z0-9-]+)$/gm)].map((match) => match[1] ?? "");
    const listed = await sitemapPaths(request);
    const llms = await (await request.get("/llms.txt")).text();
    for (const path of unlisted) {
      expect(listed).not.toContain(path);
      expect(llms).not.toContain(path);
    }
  });
});

test.describe("search and AI readiness", () => {
  test("robots.txt allows crawling, keeps admins out and points to the sitemap", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Disallow: /showcase/*/admin");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).not.toMatch(/^Disallow: \/$/m);
    expect(robots).not.toMatch(/GPTBot|ClaudeBot|PerplexityBot|Google-Extended|CCBot/);
    expect(robots).toMatch(/Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/);
  });

  test("sitemap gives every public page its own date and leaves the admins out", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1] ?? "");
    expect(urls).toHaveLength(knownPublicPaths.length);
    for (const url of urls) expect(url).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(xml).not.toContain("/admin");
  });

  test("llms.txt lists every public page, the location, the team and the Studio's service page", async ({ request }) => {
    const text = await (await request.get("/llms.txt")).text();
    const own = (url: URL) => url.hostname.startsWith("automation.") || url.hostname === "localhost";
    const urls = new Set(
      [...text.matchAll(/https?:\/\/[^\s)]+/g)]
        .map((match) => new URL(match[0]))
        .filter(own)
        .map((url) => url.pathname)
    );
    for (const path of knownPublicPaths) expect(urls.has(path), path).toBe(true);
    expect(text).toContain("AgentNine Studio works with clients across India and abroad.");
    expect(text).not.toContain("Varanasi");
    expect(text).toContain("https://agentninestudio.com/services/ai-crm-automation");
    expect(text).toContain("Nilesh Raj, Founder & Tech Lead");
    expect(text).toContain("Mohd Ali Sibtain, Marketing Lead");
  });

  test("llms.txt lists the public builds only, with plain notes", async ({ request }) => {
    const response = await request.get("/llms.txt");
    expect(response.headers()["content-type"]).toContain("text/plain");
    const text = await response.text();
    expect(text).toContain("# AgentNine Studio Automation Showcase");
    for (const name of [
      "LumanGuide",
      "OmniCrew AI",
      "TableNine",
      "Service chat assistant",
      "Lead pipeline",
      "SyncNine",
      "Enquiry workflow"
    ])
      expect(text).toContain(name);
    expect(text).toContain("Sign-in needed");
    expect(text).toContain("paid separately");
    expect(text).not.toMatch(/demo/i);
  });

  test("structured data: the Studio, its team and the hub on every page, then each page's own nodes", async ({ page }) => {
    // biome-ignore lint/suspicious/noExplicitAny: JSON-LD nodes are loose objects.
    type Node = Record<string, any>;
    const graphOf = async (path: string): Promise<Node[]> => {
      await page.goto(path);
      return JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}")["@graph"];
    };
    const organizationId = "https://agentninestudio.com/#organization";
    const nilesh = "https://agentninestudio.com/about#nilesh-raj";
    const ali = "https://agentninestudio.com/about#mohd-ali-sibtain";

    for (const path of knownPublicPaths) {
      const graph = await graphOf(path);
      expect(
        graph.slice(0, 4).map((node) => node["@type"]),
        path
      ).toEqual(["Organization", "WebSite", "Person", "Person"]);
      const [organization, website, founder, lead] = graph as [Node, Node, Node, Node];
      expect(organization["@id"]).toBe(organizationId);
      expect(organization.founder).toEqual({ "@id": nilesh });
      expect(organization.employee).toEqual([{ "@id": nilesh }, { "@id": ali }]);
      expect(organization.address).toMatchObject({ addressLocality: "Varanasi", addressRegion: "Uttar Pradesh", addressCountry: "IN" });
      expect(organization.areaServed).toBe("Worldwide");
      expect(website.publisher).toEqual({ "@id": organizationId });
      expect([founder["@id"], founder.jobTitle, lead["@id"], lead.jobTitle]).toEqual([
        nilesh,
        "Founder & Tech Lead",
        ali,
        "Marketing Lead"
      ]);
      for (const person of [founder, lead]) {
        expect(person.sameAs).not.toContain(person.url);
        expect(new Set(person.sameAs).size).toBe(person.sameAs.length);
      }
    }

    const home = (await graphOf("/")).slice(4);
    expect(home.map((node) => node["@type"])).toEqual(["ItemList"]);
    const items: Node[] = home[0]?.itemListElement.map((element: Node) => element.item);
    expect(items).toHaveLength(7);
    for (const item of items) {
      const creators = JSON.stringify(item.creator);
      expect(creators).toContain(organizationId);
      expect(creators.includes(nilesh), item.name).toBe(["LumanGuide", "OmniCrew AI"].includes(item.name));
    }

    const section = (await graphOf("/crm")).slice(4);
    expect(section.map((node) => node["@type"])).toEqual(["BreadcrumbList", "ItemList"]);

    const sample = (await graphOf("/showcase/crm")).slice(4);
    expect(sample[0]?.["@type"]).toBe("BreadcrumbList");
    expect(sample[0]?.itemListElement.map((item: Node) => item.name)).toEqual(["Home", "CRM and lead follow-up", "Lead pipeline"]);
  });

  test("the comparison page answers first, has a byline and its FAQ data matches the page word for word", async ({ page }) => {
    await page.goto("/crm/existing-or-custom-crm");
    await expect(page.locator(".anc-hero .anc-lead")).toContainText("Setting up the CRM you already use suits most teams");
    await expect(page.locator(".anc-byline")).toHaveText("Written by Nilesh Raj, Founder & Tech Lead. Updated 3 December 2026.");
    await expect(page.locator(".anc-byline time")).toHaveAttribute("datetime", "2026-12-03");
    const table = page.getByRole("table", { name: "Your existing CRM compared with a custom CRM" });
    await expect(table.getByRole("rowheader")).toHaveText([
      "What it is",
      "Set-up",
      "Running costs",
      "Fitting your workflow",
      "Connecting your tools",
      "Ownership"
    ]);
    const graph = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}")["@graph"];
    const webPage = graph.find((node: { "@type": string }) => node["@type"] === "WebPage");
    expect(webPage.author).toEqual({ "@id": "https://agentninestudio.com/about#nilesh-raj" });
    expect(webPage.dateModified).toBe("2026-12-03");
    const faq = graph.find((node: { "@type": string }) => node["@type"] === "FAQPage");
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(3);
    const main = page.locator("main");
    for (const question of faq.mainEntity) {
      await expect(main.getByRole("heading", { level: 3, name: question.name, exact: true })).toBeVisible();
      await expect(main.getByText(question.acceptedAnswer.text, { exact: true })).toBeVisible();
    }
    await page.goto("/crm");
    await page.getByRole("link", { name: "Your existing CRM or a custom CRM?" }).click();
    await expect(page).toHaveURL(/\/crm\/existing-or-custom-crm$/);
  });

  test("the home and section pages list their builds in a table with a caption and header scopes", async ({ page }) => {
    for (const [path, rows] of [
      ["/", 7],
      ["/ai-assistants", 2],
      ["/crm", 2],
      ["/workflow-automation", 3]
    ] as const) {
      await page.goto(path);
      const table = page.locator("table.anc-table");
      await expect(table).toHaveCount(1);
      await expect(table.locator("caption")).not.toBeEmpty();
      await expect(table.locator("thead th[scope=col]")).toHaveCount(5);
      await expect(table.locator("tbody th[scope=row]")).toHaveCount(rows);
    }
    await page.goto("/");
    const omnicrew = page.locator("table.anc-table tr", { has: page.getByRole("rowheader", { name: "OmniCrew AI" }) });
    await expect(omnicrew.locator('td[data-label="Built with"]')).toHaveText("CrewAI, FastAPI and React");
    await expect(omnicrew.locator('td[data-label="Label"]')).toHaveText("Our own site");
  });

  test("every page links to the Studio's AI, CRM and automation service page", async ({ page }) => {
    for (const path of [...knownPublicPaths, "/showcase/crm/admin", "/not-a-page"]) {
      await page.goto(path);
      await expect(page.locator('a[href="https://agentninestudio.com/services/ai-crm-automation"]'), path).toHaveCount(1);
    }
  });

  test("key content is in the HTML before any script runs", async ({ request }) => {
    for (const [path, text] of [
      ["/", "Every build at a glance"],
      ["/crm/existing-or-custom-crm", "Can you work with the CRM we already use?"],
      ["/showcase/assistant", "It answers common questions from approved answers"],
      ["/showcase/crm", "Leads from the website form and WhatsApp on one board"],
      ["/showcase/syncnine", "WhatsApp, Instagram and Facebook chats, leads, campaigns and posts in one place"],
      ["/showcase/workflow", "Send an enquiry and watch it get checked"]
    ] as const) {
      const html = await (await request.get(path)).text();
      expect(html.replace(/<script[\s\S]*?<\/script>/g, ""), path).toContain(text);
    }
  });

  test("the share image is a PNG", async ({ request }) => {
    const response = await request.get("/opengraph-image");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
  });
});

test.describe("security", () => {
  test("/terms and /privacy redirect to the Studio site; /showcase and old build pages go home", async ({ request }) => {
    for (const [path, target] of [
      ["/terms", "https://agentninestudio.com/terms"],
      ["/privacy", "https://agentninestudio.com/privacy"],
      ["/showcase", "/"],
      ["/builds/omnicrew-ai", "/"]
    ] as const) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(301);
      expect(new URL(response.headers().location ?? "", "http://x").href.replace("http://x", "")).toBe(target);
    }
  });

  test("every page carries the security headers", async ({ request }) => {
    for (const path of ["/", "/showcase/assistant", "/showcase/assistant/admin", "/sitemap.xml"]) {
      const headers = (await request.get(path)).headers();
      expect(headers["content-security-policy"]).toContain("default-src 'self'");
      expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(headers["content-security-policy"]).toContain("object-src 'none'");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["permissions-policy"]).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\).*payment=\(\)/);
      expect(headers["strict-transport-security"]).toContain("max-age=");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["x-powered-by"]).toBeUndefined();
    }
  });

  test("the sign-in values appear nowhere in the exported site", () => {
    const creds = devVars();
    test.skip(!creds, "No .dev.vars to check against.");
    if (!creds) return;
    const files = filesIn(join(process.cwd(), "out"), () => true);
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const content = readFileSync(file).toString("latin1");
      expect(content.includes(creds.password), file).toBe(false);
      expect(content.includes(creds.id), file).toBe(false);
      expect(content.includes("SAMPLE_ADMIN_PASSWORD"), file).toBe(false);
    }
  });

  test("the outside tools' details aren't bundled into browser scripts", async ({ request }) => {
    const llms = await (await request.get("/llms.txt")).text();
    expect(llms).toContain("omnicrew-ai.vercel.app");
    const bundle = filesIn(join(process.cwd(), "out", "_next", "static"), (file) => file.endsWith(".js"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(bundle).not.toContain("omnicrew-ai.vercel.app");
    expect(bundle).not.toContain("lumanguide-app.streamlit.app");
  });
});

test.describe("motion and keyboard", () => {
  test("reduced motion turns off smooth scrolling and hover movement", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
    expect(
      await page
        .locator(".anc-button")
        .first()
        .evaluate((element) => getComputedStyle(element).transitionDuration)
    ).toBe("0s");
    await context.close();
  });

  test("the skip link is the first stop and shows a focus ring", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    expect(await skip.evaluate((element) => getComputedStyle(element).top)).toBe("8px");
  });

  test("the chat works from the keyboard", async ({ page }) => {
    await page.goto("/showcase/assistant");
    await page.getByLabel("Your message").focus();
    await page.keyboard.type("When are you open?");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("list", { name: "Chat messages" })).toContainText("Monday to Saturday");
    const outline = await page.getByLabel("Your message").evaluate((element) => getComputedStyle(element).outlineStyle);
    expect(outline).not.toBe("none");
  });

  test("the phone menu opens, closes on Escape and returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  });

  test("tap targets are at least 44px on phones", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of knownPublicPaths) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, summary")]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) return false;
            if (element.closest("p")) return false; // links inside a sentence are exempt (WCAG 2.5.8)
            if (
              element instanceof HTMLInputElement &&
              (element.type === "radio" || element.type === "checkbox" || element.type === "hidden")
            )
              return false;
            return box.height < 44 && !element.classList.contains("anc-skip");
          })
          .map(
            (element) =>
              `${element.tagName} ${element.textContent?.trim().slice(0, 40)} ${Math.round(element.getBoundingClientRect().height)}px`
          )
      );
      expect(small, path).toEqual([]);
    }
  });
});
