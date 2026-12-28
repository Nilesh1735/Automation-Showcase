import { randomInt } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";

/**
 * One story, from an empty Console to a client who pays, is paused and leaves, with that client's own SyncNine beside
 * it. The tests follow on from each other.
 */
test.describe.configure({ mode: "serial" });

const site = "http://127.0.0.1:3012";
const syncnine = "http://127.0.0.1:3013";
const studioKey = "made-for-tests-studio-key-0000000000000000";
const owner = { email: "owner@example.com", password: "an owner's password" };
const person = { email: "lead004@example.com", password: "a client's password" };

const problems: string[] = [];
const contexts: BrowserContext[] = [];
let page: Page;
/** The client's own screen. */
let theirs: Page;
let clientPage = "";
let payLink = "";

/** Any address, so each person's tries are counted apart. */
async function newPage(browser: Browser) {
  const network = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  const context = await browser.newContext({ baseURL: site, extraHTTPHeaders: { "cf-connecting-ip": network } });
  contexts.push(context);
  const opened = await context.newPage();
  opened.on("dialog", (dialog) => dialog.accept());
  opened.on("pageerror", (error) => problems.push(`${opened.url()} ${error.message}`));
  opened.on("console", (line) => {
    if (line.type() === "error") problems.push(`${opened.url()} ${line.text()}`);
  });
  opened.on("response", (response) => {
    if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
  });
  return opened;
}

const studio = async (ask: object) => {
  const response = await fetch(`${site}/api/studio`, {
    method: "POST",
    headers: { authorization: `Bearer ${studioKey}`, "content-type": "application/json" },
    body: JSON.stringify(ask)
  });
  return response.json();
};

/** Presses a button on the page and waits for it to say this. */
async function press(on: Page, button: string, says: RegExp) {
  await on.getByRole("button", { name: button, exact: true }).click();
  await expect(on.locator('main [role="status"]').filter({ hasText: says }).first()).toBeVisible();
}
const status = () => page.locator("main .anc-pill").first();
/** What the page offers to copy under this label. */
const copied = (label: string) =>
  page
    .locator(".anc-copy")
    .filter({ hasText: `Copy ${label}` })
    .locator("code");

const textOf = async (place: Locator) => (await place.textContent()) ?? "";

async function choosePassword(on: Page, link: string, password: string) {
  await on.goto(link);
  await on.getByLabel("New password (at least 10 characters)").fill(password);
  await on.getByLabel("New password again").fill(password);
  await on.getByRole("button", { name: "Save and sign in" }).click();
}

test.beforeAll(async ({ browser }) => {
  page = await newPage(browser);
  theirs = await newPage(browser);
});
test.afterAll(async () => {
  for (const context of contexts) await context.close();
});
test.afterEach(() => {
  expect(problems).toEqual([]);
});

test("the owner's first link leads to a password and an empty Console", async () => {
  const { link } = await studio({ do: "sign-in link", email: owner.email, name: "Owner" });
  await choosePassword(page, link, owner.password);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Nothing to check right now.")).toBeVisible();
  await expect(page.getByText("Add the UPI ID payments go to before making payment links.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link has ended" })).toBeVisible();
});

test("the owner sets where payments go", async () => {
  await page.goto("/settings");
  await expect(page.getByLabel("Monthly price in rupees")).toHaveValue("3499");
  await page.getByLabel("UPI ID payments go to").fill("name@bank");
  await press(page, "Save", /Saved/);
  await page.reload();
  await expect(page.getByLabel("UPI ID payments go to")).toHaveValue("name@bank");
  await expect(page.getByText("₹3,499 a month becomes ₹2,799.")).toBeVisible();
});

test("a new client is added on the offer", async () => {
  await page.goto("/clients");
  await expect(page.getByText("No clients yet. Add the first one below.")).toBeVisible();
  await page.getByLabel("Business name").fill("Customer 1");
  await page.getByLabel("Contact person").fill("Lead 004");
  await page.getByLabel("WhatsApp number, with country code").fill("+91 98765 43210");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByLabel(/Offer: 20% off/).check();
  await page.getByRole("button", { name: "Add client" }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  clientPage = page.url();
  await expect(page.getByRole("heading", { name: "Customer 1" })).toBeVisible();
  await expect(status()).toHaveText("Not paid yet");
  await expect(page.getByText("1 of 20 places used.")).toBeVisible();
});

test("their own SyncNine is made here, and they sign in to it", async () => {
  await expect(page.getByLabel("Email they sign in with")).toHaveValue(person.email);
  await press(page, "Make their SyncNine", /Their SyncNine is ready/);
  const link = await textOf(copied("Link"));
  expect(link).toContain(`${syncnine}/password?key=`);
  const send = page.getByRole("link", { name: "Send on WhatsApp" });
  await expect(send).toHaveAttribute("href", /^https:\/\/wa\.me\/919876543210\?text=Hi%20Lead%20004/);
  await expect(page.getByRole("button", { name: "New sign-in link" })).toBeVisible();
  await expect(copied("Where they sign in")).toHaveText(`${syncnine}/login`);

  await choosePassword(theirs, link, person.password);
  await theirs.waitForURL(/\/whatsapp\/chat/);
  // Nobody has paid yet, so it's there but doesn't send.
  await expect(theirs.getByText(/first payment/).first()).toBeVisible();
});

test("they pay by link, and their SyncNine opens as soon as it's marked paid", async () => {
  await page.getByRole("button", { name: "New payment link" }).click();
  await expect(page.getByText("SN-0001: ₹2,799")).toBeVisible();
  payLink = await textOf(copied("Pay link"));

  await theirs.goto(payLink);
  await expect(theirs.getByRole("heading", { name: "Pay ₹2,799" })).toBeVisible();
  await expect(theirs.getByText("20% off, ₹700")).toBeVisible();
  await expect(theirs.getByRole("img", { name: "UPI QR code to pay ₹2,799" })).toBeVisible();
  // Shown on phones only, where a UPI app can open.
  await expect(theirs.getByRole("link", { name: "Open UPI app", includeHidden: true })).toHaveAttribute(
    "href",
    /^upi:\/\/pay\?pa=name@bank&.*am=2799\.00/
  );
  await theirs.getByLabel("UPI reference (UTR)").fill("123");
  await press(theirs, "I've paid", /12-digit UPI reference/);
  await theirs.getByLabel("UPI reference (UTR)").fill("1234 5678 9012");
  await theirs.getByRole("button", { name: "I've paid" }).click();
  await expect(theirs.getByText("We've got your UPI reference 123456789012.")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Payments 1 to check" })).toBeVisible();
  await expect(page.getByText("123456789012")).toBeVisible();
  await page.goto(clientPage);
  await page.getByRole("button", { name: "Mark paid" }).click();
  await expect(status()).toHaveText("Active");
  await expect(page.getByText(/Marked paid/).first()).toBeVisible();

  await theirs.goto(payLink);
  await expect(theirs.getByRole("heading", { name: "Paid. Thank you." })).toBeVisible();
  await theirs.getByRole("link", { name: "View receipt" }).click();
  await expect(theirs.getByRole("heading", { name: "Receipt" })).toBeVisible();
  await expect(theirs.getByText("SN-0001")).toBeVisible();
  await theirs.goto(`${syncnine}/whatsapp/chat`);
  await expect(theirs.getByText(/first payment/)).toHaveCount(0);
});

test("a pause stops their SyncNine at once, and resuming brings it back", async () => {
  await press(page, "Pause", /Their SyncNine has stopped sending/);
  await expect(status()).toHaveText("Paused");
  await theirs.goto(`${syncnine}/whatsapp/chat`);
  await expect(theirs.getByRole("heading", { name: "SyncNine is paused" })).toBeVisible();
  await press(page, "Resume", /Resumed/);
  await theirs.goto(`${syncnine}/whatsapp/chat`);
  await expect(theirs.getByRole("heading", { name: "SyncNine is paused" })).toHaveCount(0);
});

test("someone who forgot their password gets a new link", async () => {
  await press(page, "New sign-in link", /choose a new password/);
  const link = await textOf(copied("Link"));
  await choosePassword(theirs, link, "a second password");
  await theirs.waitForURL(/\/whatsapp\/chat/);
});

test("an email that already signs in can't be used for another client", async () => {
  await page.goto("/clients");
  await page.getByLabel("Business name").fill("Customer 2");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByRole("button", { name: "Add client" }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  await page.getByLabel("Name of the person who signs in first").fill("Person 2");
  await press(page, "Make their SyncNine", /already signs in/);
  // What was typed is still there to correct.
  await expect(page.getByLabel("Name of the person who signs in first")).toHaveValue("Person 2");
});

test("details are saved, and the list finds clients by status and name", async () => {
  await page.goto(clientPage);
  await page.getByLabel("Notes").fill("Calls on Mondays");
  await press(page, "Save details", /Saved/);
  await page.reload();
  await expect(page.getByLabel("Notes")).toHaveValue("Calls on Mondays");
  await expect(page.getByText("Details changed")).toBeVisible();

  const listed = page.locator("tbody th");
  await page.goto("/clients");
  await expect(listed).toHaveText([/Customer 1/, /Customer 2/]);
  await page.getByRole("link", { name: "Active", exact: true }).click();
  await expect(listed).toHaveText([/Customer 1/]);
  await page.goto("/clients");
  await page.getByLabel("Search clients by name").fill("customer 2");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(listed).toHaveText([/Customer 2/]);
});

test("cancelling ends the waiting link and their place in the offer", async () => {
  await page.goto(clientPage);
  await page.getByRole("button", { name: "New payment link" }).click();
  const second = await textOf(copied("Pay link"));
  await page.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(status()).toHaveText("Cancelled");
  await expect(page.getByText("Offer ended")).toBeVisible();
  await theirs.goto(second);
  await expect(theirs.getByRole("heading", { name: "Link cancelled" })).toBeVisible();
  await theirs.goto(`${syncnine}/whatsapp/chat`);
  await expect(theirs.getByRole("heading", { name: /ended/ })).toBeVisible();
  await page.goto("/payments?show=paid");
  await expect(page.getByText("SN-0001")).toBeVisible();
  await expect(page.getByText("SN-0002")).toHaveCount(0);
});

test("every page passes accessibility checks and fits a small phone", async () => {
  for (const path of ["/", "/clients", clientPage, "/payments", "/payments?show=cancelled", "/settings", payLink]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(
      found.violations.map(({ id, nodes }) => `${path} ${id} ${nodes[0]?.html}`),
      path
    ).toEqual([]);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});
