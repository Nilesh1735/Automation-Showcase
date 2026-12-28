import type { Page } from "@playwright/test";
import { expect, form, open, press, test } from "./app";

test.use({ topic: "chats" });
const reply = (page: Page) => page.getByRole("textbox", { name: /^Reply to/ });
const said = (page: Page, text: string) => page.locator(".anc-chat-log > li").filter({ hasText: text });

async function openChat(page: Page, name: string) {
  await open(page, "/whatsapp/chat");
  await page.getByLabel("Search chats").fill(name);
  await page.getByRole("button", { name: "Search" }).click();
  await page
    .locator(".anc-inbox-list a")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first()
    .click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
}

test("sends a reply to WhatsApp, and shows it at once", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  await reply(page).fill("Yes, Friday at 8 is free");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(said(page, "Yes, Friday at 8 is free")).toBeVisible({ timeout: 1500 });
  await expect
    .poll(async () => (await business.row("messages", { body: "Yes, Friday at 8 is free" }))?.status)
    .toBe("sent");
  const [sent] = await business.calls("Yes, Friday at 8 is free", business.numbers.phone);
  expect(sent?.sent).toMatchObject({ to: "919800000001" });
});

test("marks a message Meta refuses", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  await reply(page).fill("please fail this one");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page
      .locator("main")
      .getByText(/Not sent:/)
      .first()
  ).toBeVisible();
  expect((await business.row("messages", { body: "please fail this one" }))?.status).toBe("failed");
});

test("sends replies typed quickly in order, each shown once", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  for (const text of ["Quick one", "Quick two", "Quick three"]) {
    await reply(page).fill(text);
    await reply(page).press("Enter");
  }
  const sent = async () =>
    (await business.rows("messages"))
      .filter((row) => String(row.body).startsWith("Quick") && row.status === "sent")
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((row) => row.body);
  await expect.poll(sent).toEqual(["Quick one", "Quick two", "Quick three"]);
  await page.waitForTimeout(2500);
  for (const text of ["Quick one", "Quick two", "Quick three"]) await expect(said(page, text)).toHaveCount(1);
});

test("gives back a refused reply sent between two others", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  for (const text of ["Before it", "this will fail too", "After it"]) {
    await reply(page).fill(text);
    await reply(page).press("Enter");
  }
  await expect(reply(page)).toHaveValue(/this will fail too/);
  await expect(page.locator(".anc-chat-form > .anc-feedback.is-error").first()).toBeVisible();
  for (const body of ["Before it", "After it"])
    await expect.poll(async () => (await business.row("messages", { body }))?.status).toBe("sent");
});

test("still sends after switching to another chat", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  for (const text of ["Switch one", "Switch two"]) {
    await reply(page).fill(text);
    await reply(page).press("Enter");
  }
  await page.locator(".anc-inbox-list a").nth(2).click();
  for (const body of ["Switch one", "Switch two"])
    await expect.poll(async () => (await business.row("messages", { body }))?.status).toBe("sent");
});

test("shows earlier messages, older chats, and finds a chat by name", async ({ page }) => {
  await open(page, "/whatsapp/chat");
  const messages = await page.locator(".anc-chat-log > li").count();
  await page.getByRole("link", { name: "Show earlier messages" }).click();
  await expect.poll(() => page.locator(".anc-chat-log > li").count()).toBeGreaterThan(messages);
  await open(page, "/whatsapp/chat");
  const chats = await page.locator(".anc-inbox-list > li").count();
  await page.getByRole("link", { name: "Show older chats" }).click();
  await expect.poll(() => page.locator(".anc-inbox-list > li").count()).toBeGreaterThan(chats);
  await openChat(page, "Customer 250");
  await expect(page.locator(".anc-inbox-list > li")).toHaveCount(1);
});

test("saves a chat's status and who handles it", async ({ page, business }) => {
  await openChat(page, "Customer 6");
  const details = form(page, "Save");
  await details.getByLabel("Status").selectOption({ label: "Resolved" });
  await details.getByLabel("Handled by").selectOption({ label: "Agent" });
  await press(page, details, "Save", /saved/i);
  const contact = await business.row("contacts", { name: "Customer 6" });
  const agent = await business.row("staff", { name: "Agent" });
  expect(await business.row("conversations", { contact_id: contact?.id ?? "" })).toMatchObject({
    status: "resolved",
    assignee: agent?.user_id
  });
});

test("after 24 hours only a template can go", async ({ page, business }) => {
  await openChat(page, "Customer 60");
  await expect(reply(page)).toHaveCount(0);
  await press(page, form(page, "Send the template"), "Send the template", /sent/i);
  const calls = await business.calls("919800000060", business.numbers.phone);
  expect(calls.map((call) => call.sent?.type)).toEqual(["template"]);
});

test("sends a form, and opening a chat clears its badge", async ({ page, business }) => {
  await openChat(page, "Customer 5");
  await page
    .locator("summary")
    .filter({ hasText: /Send a form/ })
    .first()
    .click();
  await press(page, form(page, "Send the form"), "Send the form", /form sent/i);
  await openChat(page, "Customer 4");
  const contact = await business.row("contacts", { name: "Customer 4" });
  await expect
    .poll(async () => (await business.row("conversations", { contact_id: contact?.id ?? "" }))?.unread)
    .toBe(0);
});

test("sends a photo from the computer", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  const file = { name: "menu.png", mimeType: "image/png", buffer: await page.screenshot() };
  await page.locator('main input[type="file"]').first().setInputFiles(file);
  await expect(page.locator("main").getByText(/uploading/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect
    .poll(async () => (await business.rows("messages")).findLast((row) => row.kind === "image")?.status)
    .toBe("sent");
  const kept = JSON.parse(String((await business.rows("messages")).findLast((row) => row.kind === "image")?.media));
  const shown = await page.request.get(`/api/media?path=${kept.path}`);
  expect(shown.headers()["content-type"]).toBe("image/png");
  expect((await shown.body()).equals(file.buffer)).toBe(true);
});

test("Direct Message sends a template to anyone, and text only within 24 hours", async ({ page, business }) => {
  await open(page, "/whatsapp/direct");
  const template = page.locator("main form").nth(0);
  await template.getByLabel("Number with country code").fill("919822220001");
  await template.getByLabel("Name (optional)").fill("Customer 901");
  await press(page, template, "Send", /sent to \+919822220001/i);
  const [sent] = await business.calls("919822220001", business.numbers.phone);
  expect(sent?.sent).toMatchObject({ type: "template", template: { name: "booking_reminder" } });
  const text = page.locator("main form").nth(1);
  await text.getByLabel("Number with country code").fill("919822220009");
  await text.getByLabel("Message").fill("Hello there");
  await press(page, text, "Send", /24 hours/i);
  expect(await business.calls("919822220009", business.numbers.phone)).toEqual([]);
  await text.getByLabel("Number with country code").fill("919800000003");
  await text.getByLabel("Message").fill("Your table is ready");
  await press(page, text, "Send", /sent to/i);
});

for (const channel of ["instagram", "facebook"]) {
  test(`replies to a direct message on ${channel}`, async ({ page, business }) => {
    await open(page, `/${channel}/messages`);
    await reply(page).fill(`Hello from ${channel}`);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect
      .poll(async () => (await business.row("messages", { body: `Hello from ${channel}` }))?.status)
      .toBe("sent");
  });
}
