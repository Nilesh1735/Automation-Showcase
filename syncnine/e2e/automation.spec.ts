import { expect, form, open, press, section, test } from "./app";

test.use({ topic: "automation" });

test("adds a rule, moves it, turns it off, edits and deletes it", async ({ page, business }) => {
  const hours = () => section(page, "rule-list").locator("li").filter({ hasText: "Hours" });
  const kept = () => business.row("rules", { name: "Hours" });
  await open(page, "/whatsapp/rules");
  const added = form(page, "Add the rule");
  await added.getByLabel("Rule name").fill("Hours");
  await added.locator('[name="keywords"]').fill("timing, hours");
  await added.locator('[name="reply"]').fill("We open at noon.");
  await press(page, added, "Add the rule", /saved|added/i);
  await open(page, "/whatsapp/rules");
  await hours().getByRole("button", { name: "Move up" }).click();
  await expect.poll(async () => (await kept())?.position).toBe(1);
  await open(page, "/whatsapp/rules");
  await hours().getByRole("button", { name: "Turn off" }).click();
  await expect.poll(async () => (await kept())?.active).toBe(0);
  await open(page, "/whatsapp/rules");
  await hours().getByRole("link", { name: /Edit/ }).click();
  const edited = form(page, "Save the rule");
  await edited.locator('[name="reply"]').fill("We open at 11.");
  await press(page, edited, "Save the rule", /saved/i);
  expect((await kept())?.reply).toBe("We open at 11.");
  await open(page, "/whatsapp/rules");
  await hours().getByRole("button", { name: "Delete" }).click();
  await expect.poll(kept).toBeUndefined();
});

test("sends a new template to Meta, and deletes it", async ({ page, business }) => {
  await open(page, "/whatsapp/templates");
  const template = form(page, "Send to Meta for approval");
  await template.locator('[name="name"]').fill("table_ready");
  await template.locator('[name="body"]').fill("Hi {{1}}, your table is ready.");
  await template.locator('[name="example_1"]').fill("Customer");
  await press(page, template, "Send to Meta for approval", /sent|approv|waiting/i);
  expect(await business.row("templates", { name: "table_ready" })).toBeDefined();
  await open(page, "/whatsapp/templates");
  await form(page, "Delete", page.locator("main tr").filter({ hasText: "table_ready" }))
    .getByRole("button", { name: "Delete" })
    .click();
  await expect.poll(() => business.row("templates", { name: "table_ready" })).toBeUndefined();
});

test("makes a WhatsApp form, sends it, checks it and takes it away", async ({ page, business }) => {
  await open(page, "/whatsapp/flows");
  const made = form(page, "Create on Meta");
  await made.locator('[name="name"]').fill("Party enquiry");
  await made.locator('[name="title"]').fill("Plan a party");
  await made.locator('[name="field_label_0"], [name="field_label_1"]').first().fill("Your name");
  await press(page, made, "Create on Meta", /created|made|saved|draft/i);
  const send = page
    .locator("main form")
    .filter({ has: page.getByLabel("Button", { exact: true }) })
    .last();
  await send.getByLabel("Number with country code").fill("919800000003");
  await press(page, send, "Send", /sent/i);
  const row = () => page.locator("main tr, main li").filter({ hasText: "Party enquiry" }).first();
  await open(page, "/whatsapp/flows");
  await row().getByRole("button", { name: "Check status" }).click();
  await expect.poll(async () => (await business.row("flows", { name: "Party enquiry" }))?.status).toBe("PUBLISHED");
  await open(page, "/whatsapp/flows");
  await row()
    .getByRole("button", { name: /Delete|Retire/ })
    .first()
    .click();
  await expect
    .poll(async () => (await business.row("flows", { name: "Party enquiry" }))?.status ?? "DEPRECATED")
    .toBe("DEPRECATED");
});
