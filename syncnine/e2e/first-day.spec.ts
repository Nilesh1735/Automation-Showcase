import { randomUUID } from "node:crypto";
import { expect, test as plain } from "@playwright/test";
import { Business, call, form, newPage, open, press, site } from "./app";
import { appSecret, numbers, verifyToken } from "./sample";

/** From the Console's call to the first answered customer: what a new client does, on an empty business. */
plain("a new business goes from its link to its first customer", async ({ browser }) => {
  plain.setTimeout(90_000);
  const problems: string[] = [];
  const ids = numbers();
  const email = `new${ids.own}@example.com`;
  const { workspace, link } = await call({
    do: "make",
    business: "First Business",
    name: "Person 1",
    email,
    licence: ""
  });
  const business = new Business(workspace, ids);
  const page = await newPage(browser, problems);

  await page.goto(link);
  await expect(page.getByText(email)).toBeVisible();
  await page.getByLabel("New password (at least 10 characters)").fill("a first password");
  await page.getByLabel("New password again").fill("a first password");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await page.waitForURL(/\/whatsapp\/chat/);
  for (const table of ["contacts", "messages", "leads", "campaigns", "rules", "posts", "templates"])
    expect(await business.rows(table), table).toEqual([]);

  await open(page, "/whatsapp/setup");
  // The address Meta calls names this business.
  await expect(page.locator("main")).toContainText(`${site}/api/webhooks/meta/${workspace}`);
  const app = page
    .locator("main form")
    .filter({ has: page.locator('[name="verify_token"]') })
    .first();
  await app.locator('[name="app_id"]').fill(`1${ids.page.slice(1)}`);
  await app.locator('[name="app_secret"]').fill(appSecret);
  await app.locator('[name="verify_token"]').fill(verifyToken);
  await press(page, app, "Save", /saved/i);
  const whatsapp = page
    .locator("main form")
    .filter({ has: page.locator('[name="waba_id"]') })
    .first();
  await whatsapp.locator('[name="access_token"]').fill("EAAmadefortests0123456789");
  await whatsapp.locator('[name="phone_number_id"]').fill(ids.phone);
  await whatsapp.locator('[name="waba_id"]').fill(ids.account);
  await press(page, whatsapp, "Connect", /connected to/i);
  const check = `hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=777`;
  expect(await (await fetch(`${site}/api/webhooks/meta/${workspace}?${check}`)).text()).toBe("777");

  await open(page, "/facebook/settings");
  await page.getByRole("link", { name: "Connect with Facebook" }).click();
  await expect(page.locator("main")).toContainText("Sample Business");
  await expect.poll(async () => (await business.row("connections", { kind: "facebook" }))?.connected).toBe(1);

  await open(page, "/whatsapp/rules");
  const rule = form(page, "Add the rule");
  await rule.getByLabel("Rule name").fill("Price");
  await rule.locator('[name="keywords"]').fill("price");
  await rule.locator('[name="reply"]').fill("Here is our price list.");
  await rule.locator('[name="save_lead"]').check();
  await press(page, rule, "Add the rule", /added|saved/i);
  const id = `wamid.${randomUUID()}`;
  expect(await business.text("919811112222", "First person", "What's the price?", {}, id)).toBe(200);
  expect(await business.row("messages", { body: "Here is our price list." })).toMatchObject({ status: "sent" });
  expect(await business.rows("leads")).toHaveLength(1);
  await open(page, "/whatsapp/chat");
  await page.getByRole("textbox", { name: /^Reply to/ }).fill("Happy to help");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".anc-chat-log > li").filter({ hasText: "Happy to help" })).toContainText("Sent");

  // The link worked once.
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link has ended" })).toBeVisible();
  expect(problems).toEqual([]);
  await page.context().close();
});
