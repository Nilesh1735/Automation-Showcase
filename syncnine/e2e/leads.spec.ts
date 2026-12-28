import { expect, form, open, press, section, test } from "./app";

test.use({ topic: "leads" });
const today = () => new Date(Date.now() + 5.5 * 3_600_000);
const inDays = (days: number) => new Date(today().getTime() + days * 86_400_000).toISOString().slice(0, 10);

test("adds a lead by hand, once per number, and refuses a wrong number", async ({ page, business }) => {
  const add = async (name: string, number: string) => {
    await open(page, "/leads");
    const lead = form(page, "Add the lead");
    await lead.getByLabel("Name").fill(name);
    await lead.getByLabel("Number with country code").fill(number);
    await lead.getByLabel("What they want").fill("Party for twenty");
    return lead;
  };
  await (await add("Lead 101", "919811110101")).getByRole("button", { name: "Add the lead" }).click();
  await expect
    .poll(() => business.row("leads", { name: "Lead 101" }))
    .toMatchObject({
      phone: "919811110101",
      need: "Party for twenty",
      stage: "new",
      source: "manual"
    });
  await (await add("Lead 101 again", "919811110101")).getByRole("button", { name: "Add the lead" }).click();
  await page.waitForTimeout(1500);
  const open_ = (await business.rows("leads")).filter(
    (lead) => lead.phone === "919811110101" && lead.stage !== "won" && lead.stage !== "lost"
  );
  expect(open_).toHaveLength(1);
  await press(page, await add("Lead 102", "12"), "Add the lead", /number/i);
});

test("moves a lead on the board, and finds one by name", async ({ page, business }) => {
  const contacted = async () => (await business.rows("leads")).filter((lead) => lead.stage === "contacted").length;
  await open(page, "/leads");
  const before = await contacted();
  await page.getByRole("button", { name: "Move to Contacted" }).first().click();
  await expect.poll(contacted).toBe(before + 1);
  await open(page, "/leads?view=list");
  const search = form(page, "Show");
  await search.getByLabel("Search").fill("Customer 12");
  await search.getByRole("button", { name: "Show" }).click();
  await page.waitForURL(/Customer/);
  await expect(page.locator("main tbody tr")).toHaveCount(1);
});

test("saves a lead's details, notes and why it was lost, then deletes it but not the chat", async ({
  page,
  business
}) => {
  const lead = await business.row("leads", { name: "Customer 1" });
  await open(page, `/leads/${lead?.id}`);
  const details = form(page, "Save");
  await details.getByLabel("What they want").fill("Dinner for six");
  await details.getByLabel("Stage").selectOption("lost");
  await details.locator('[name="lost_reason"]').fill("Chose another day");
  await press(page, details, "Save", /saved/i);
  expect(await business.row("leads", { id: lead?.id ?? "" })).toMatchObject({
    need: "Dinner for six",
    stage: "lost",
    lost_reason: "Chose another day"
  });
  const note = form(page, "Add note");
  await note.getByLabel("Note").fill("Asked us to call in January");
  await note.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator("main").getByText("Asked us to call in January")).toBeVisible();
  await expect(note.getByLabel("Note")).toHaveValue("");
  await page.getByRole("button", { name: "Delete this lead" }).click();
  await expect.poll(() => business.row("leads", { id: lead?.id ?? "" })).toBeUndefined();
  expect(await business.row("conversations", { contact_id: lead?.contact_id ?? "" })).toBeDefined();
});

for (const [word, date] of [
  ["Tomorrow", inDays(1)],
  ["In a week", inDays(7)],
  ["Done", null]
] as const) {
  test(`moves a follow-up: ${word}`, async ({ page, business }) => {
    await open(page, "/leads/follow-ups");
    const follow = form(page, word);
    const id = await follow.locator('[name="lead"]').inputValue();
    await follow.getByRole("button", { name: word }).click();
    await expect.poll(async () => (await business.row("leads", { id }))?.follow_up_on).toBe(date);
  });
}

test("renames a stage, and the board shows it", async ({ page }) => {
  const rename = async (name: string) => {
    await open(page, "/leads/settings");
    const settings = form(page, "Save");
    await settings.getByLabel("Booked").fill(name);
    await press(page, settings, "Save", /saved/i);
  };
  await rename("Visit booked");
  await open(page, "/leads");
  await expect(page.locator("main").getByRole("heading", { name: /Visit booked/ })).toBeVisible();
  await rename("Booked");
});

test("makes a lead link, turns it off and deletes it", async ({ page, business }) => {
  await open(page, "/leads/settings");
  const link = form(page, "Make the link");
  await link.getByLabel("Where it goes").fill("Shop window");
  await link.getByLabel("Ready message").fill("Hi, I saw your window.");
  await press(page, link, "Make the link", /made/i);
  const shown = page.locator("main li, main tr, main article").filter({ hasText: "Shop window" }).last();
  await form(page, "Turn off", shown).getByRole("button").first().click();
  await expect.poll(async () => (await business.row("lead_links", { name: "Shop window" }))?.active).toBe(0);
  await form(page, "Delete", shown).getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => business.row("lead_links", { name: "Shop window" })).toBeUndefined();
});

test("downloads every lead as a spreadsheet", async ({ page }) => {
  const response = await page.request.get("/api/export/leads");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("csv");
  expect((await response.text()).trim().split("\n").length).toBeGreaterThan(20);
});

test("saving a form as it opened changes nothing", async ({ page, business }) => {
  const booked = (await business.rows("leads")).find((lead) => lead.stage === "booked");
  const rule = await business.row("rules", { channel: "whatsapp" });
  const places: [string, string, string][] = [
    ["/whatsapp/setup", "wa-away", "settings"],
    ["/whatsapp/setup", "wa-optout", "settings"],
    ["/leads/settings", "lead-rules", "settings"],
    ["/team", "workspace", "settings"],
    [`/leads/${booked?.id}`, "lead-work", "leads"]
  ];
  const passing = ["updated_at", "last_tick_at", "last_webhook_at"];
  const kept = async (table: string) =>
    (await business.rows(table)).map((row) =>
      Object.entries(row)
        .filter(([name]) => !passing.includes(name))
        .map(([name, value]) => [name, /^[[{]/.test(String(value)) ? JSON.parse(String(value)) : value])
    );
  for (const [path, id, table] of places) {
    const before = await kept(table);
    await open(page, path);
    await press(page, form(page, /^Save/, section(page, id)), /^Save/, /saved/i);
    expect(await kept(table), `${path} ${id}`).toEqual(before);
  }
  const before = await kept("rules");
  await open(page, `/whatsapp/rules?edit=${rule?.id}`);
  await press(page, form(page, /^Save the rule/), /^Save the rule/, /saved/i);
  expect(await kept("rules")).toEqual(before);
});
