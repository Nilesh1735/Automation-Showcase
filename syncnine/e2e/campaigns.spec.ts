import type { Page } from "@playwright/test";
import { type Business, expect, form, open, test } from "./app";

test.use({ topic: "campaigns" });

async function people(business: Business, name: string) {
  const campaign = await business.row("campaigns", { name });
  const all = (await business.rows("campaign_recipients")).filter((row) => row.campaign_id === campaign?.id);
  return {
    campaign,
    all,
    sent: all.filter((row) => row.status === "sent"),
    left: all.filter((row) => row.status === "pending")
  };
}
const inRow = (page: Page, name: string, button: string | RegExp) =>
  form(page, button, page.locator("main tr").filter({ hasText: name })).getByRole("button", { name: button });

test("sends to pasted numbers, once each, and shows a report", async ({ page, business }) => {
  await open(page, "/whatsapp/campaigns");
  const campaign = form(page, "Save the campaign");
  await campaign.getByLabel("Campaign name").fill("Test send");
  await campaign.locator('[name="template"]').selectOption({ label: "booking_reminder (en)" });
  await campaign.getByLabel("Paste numbers").check();
  await campaign
    .locator("textarea")
    .first()
    .fill("919833330001\n919833330002, Customer 902\n919833330001\nnot a number");
  await campaign.getByRole("button", { name: "Save the campaign" }).click();
  await expect.poll(async () => (await people(business, "Test send")).all.length).toBe(2);
  await business.tick();
  await expect.poll(async () => (await people(business, "Test send")).sent.length).toBe(2);
  await business.tick();
  expect((await people(business, "Test send")).campaign?.status).toBe("done");
  expect(await business.calls("919833330001", business.numbers.phone)).toHaveLength(1);

  await open(page, "/whatsapp/campaigns");
  await page.getByRole("link", { name: "Test send" }).first().click();
  await page.locator("#report").waitFor();
  const link = await page.locator('main a[href*="/api/export/campaign"]').first().getAttribute("href");
  const report = await page.request.get(link ?? "");
  expect(report.status()).toBe(200);
  expect(await report.text()).toContain("919833330002");
});

test("keeps a scheduled campaign from a CSV file until its time, and stops it", async ({ page, business }) => {
  await open(page, "/whatsapp/campaigns");
  const campaign = form(page, "Save the campaign");
  await campaign.getByLabel("Campaign name").fill("Later send");
  await campaign.locator('[name="template"]').selectOption({ label: "winter_offer (en)" });
  await campaign.locator('input[type="file"]').setInputFiles({
    name: "people.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,phone,day\nCustomer 903,919844440001,Friday\nCustomer 904,919844440002,Sunday\n")
  });
  await campaign.getByLabel("Schedule").check();
  const choices = campaign.locator("select:visible").filter({ hasText: "Each person's name" });
  await expect(choices).toHaveCount(2);
  await choices.nth(0).selectOption({ label: "Each person's name" });
  await choices.nth(1).selectOption("day");
  await campaign.getByRole("button", { name: "Save the campaign" }).click();
  await expect.poll(async () => (await people(business, "Later send")).campaign?.status).toBe("scheduled");
  await business.tick();
  expect((await people(business, "Later send")).left).toHaveLength(2);
  expect(await business.calls("919844440001")).toEqual([]);
  await open(page, "/whatsapp/campaigns");
  await inRow(page, "Later send", "Stop").click();
  await expect.poll(async () => (await people(business, "Later send")).campaign?.status).toBe("cancelled");
});

test("carries on with a paused campaign, without sending twice", async ({ page, business }) => {
  await open(page, "/whatsapp/campaigns");
  const before = (await people(business, "Weekend offer")).left.length;
  await inRow(page, "Weekend offer", "Try again").click();
  await expect.poll(async () => (await people(business, "Weekend offer")).campaign?.status).toBe("sending");
  await business.tick();
  expect((await people(business, "Weekend offer")).left.length).toBeLessThan(before);
  const numbers = (await business.calls("winter_offer", business.numbers.phone)).map((call) => call.sent?.to);
  expect(new Set(numbers).size).toBe(numbers.length);
});

test("sends again to those it failed for", async ({ page, business }) => {
  const failed = async () => (await people(business, "Booking reminders")).all.filter((row) => row.status === "failed");
  expect((await failed()).length).toBeGreaterThan(0);
  await open(page, "/whatsapp/campaigns");
  await inRow(page, "Booking reminders", /Send again to \d+ failed/).click();
  await expect.poll(async () => (await failed()).length).toBe(0);
  // Each run sends 40 messages at most, and the campaigns before this one take their share first.
  const status = async () => {
    await business.tick();
    return (await people(business, "Booking reminders")).campaign?.status;
  };
  // A run sends one message after another, which takes a while when every test file is running.
  await expect.poll(status, { timeout: 40_000 }).toBe("done");
});
