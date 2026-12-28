import { expect, form, newPage, open, press, section, signIn, test } from "./app";
import { password } from "./sample";

test.use({ topic: "team" });

test("adds someone, gives them a new password link, changes their role and removes them", async ({
  page,
  browser,
  business,
  problems
}) => {
  const email = `person7-${business.name}@example.com`;
  await open(page, "/team");
  const add = form(page, "Add to the team");
  await add.getByLabel("Name").fill("Person 7");
  await add.getByLabel("Email").fill(email);
  await add.getByLabel("First password").fill(password);
  await press(page, add, "Add to the team", /added/i);
  const id = (await business.row("staff", { name: "Person 7" }))?.user_id ?? "";
  const person = page.locator("main li").filter({ hasText: "Person 7" });

  await person.getByRole("button", { name: "New password link" }).click();
  const link = person.getByText(/\/password\?key=/);
  await expect(link).toBeVisible();
  const theirs = await newPage(browser, problems);
  await theirs.goto(((await link.textContent()) ?? "").trim());
  await theirs.getByLabel("New password (at least 10 characters)").fill("chosen by person 7");
  await theirs.getByLabel("New password again").fill("chosen by person 7");
  await theirs.getByRole("button", { name: "Save and sign in" }).click();
  await theirs.waitForURL(/\/whatsapp\/chat/);

  await open(page, "/team");
  const role = page.getByLabel("Role for Person 7");
  await role.selectOption({ label: "Admin" });
  await page.locator("form").filter({ has: role }).getByRole("button", { name: "Save role" }).click();
  await expect.poll(async () => (await business.row("staff", { user_id: id }))?.role).toBe("admin");
  // The new role counts at once, on the page they already have open.
  await open(theirs, "/whatsapp/campaigns");
  await expect(theirs).toHaveURL(/campaigns/);

  await open(page, "/team");
  await person.getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => business.row("staff", { user_id: id })).toBeUndefined();
  await theirs.goto("/leads");
  await expect(theirs).toHaveURL(/\/login/);
  await theirs.context().close();
});

test("changes a password, and refuses a short one", async ({ page }) => {
  await open(page, "/team");
  const change = form(page, "Change password");
  await change.getByLabel("Current password").fill(password);
  await change.getByLabel("New password (at least 10 characters)").fill("short");
  await change.getByLabel("New password again").fill("short");
  expect(await change.evaluate((element) => (element as HTMLFormElement).checkValidity())).toBe(false);
  await change.getByLabel("Current password").fill("not the password");
  await change.getByLabel("New password (at least 10 characters)").fill(password);
  await change.getByLabel("New password again").fill(password);
  await press(page, change, "Change password", /current password/i);
  await change.getByLabel("Current password").fill(password);
  await change.getByLabel("New password (at least 10 characters)").fill(password);
  await change.getByLabel("New password again").fill(password);
  await press(page, change, "Change password", /changed|saved/i);
  await open(page, "/leads");
  await expect(page).toHaveURL(/\/leads$/);
});

test("saves the business name, away message and opt-outs, and runs the checks", async ({ page, business }) => {
  await open(page, "/team");
  const workspace = form(page, "Save", section(page, "workspace"));
  await workspace.getByLabel("Business name").fill("Sample Business 2");
  await press(page, workspace, "Save", /saved/i);
  await open(page, "/whatsapp/setup");
  const away = section(page, "wa-away").locator("form").first();
  await away.locator("textarea").first().fill("We're closed. We'll reply at noon.");
  await press(page, away, "Save", /saved/i);
  expect((await business.rows("settings"))[0]).toMatchObject({
    business_name: "Sample Business 2",
    away_text: "We're closed. We'll reply at noon."
  });
  await press(page, form(page, "Run the checks"), "Run the checks", /.{8,}/);
  const optOut = form(page, "Add to the opt-out list");
  await optOut.getByLabel("Number with country code").fill("919866660001");
  await press(page, optOut, "Add to the opt-out list", /added/i);
  await open(page, "/whatsapp/setup");
  const listed = page.locator("main li, main tr").filter({ hasText: "919866660001" });
  await listed.first().getByRole("button", { name: "Take off the list" }).click();
  await expect(listed).toHaveCount(0);
});

test("an agent works chats and leads, and nothing else", async ({ browser, business, people, problems }) => {
  const agent = await newPage(browser, problems);
  await signIn(agent, people.agent);
  const links = await agent
    .locator('nav[aria-label="SyncNine"] a')
    .evaluateAll((all) => all.map((link) => link.getAttribute("href")));
  for (const path of [
    "/whatsapp/setup",
    "/whatsapp/campaigns",
    "/whatsapp/rules",
    "/instagram/settings",
    "/leads/settings"
  ]) {
    expect(links).not.toContain(path);
    await agent.goto(path);
    await expect(agent).toHaveURL(/reason=admins-only/);
    await expect(agent.locator("main")).toContainText(/admin/i);
  }
  await open(agent, "/whatsapp/chat");
  await agent.getByRole("textbox", { name: /^Reply to/ }).fill("Reply from the agent");
  await agent.getByRole("button", { name: "Send", exact: true }).click();
  await expect
    .poll(async () => (await business.row("messages", { body: "Reply from the agent" }))?.status)
    .toBe("sent");
  expect((await agent.request.get("/api/export/leads", { maxRedirects: 0 })).status()).toBe(403);

  await agent.getByRole("button", { name: "Sign out" }).click();
  await agent.waitForURL(/\/login/);
  await agent.goto("/leads");
  await expect(agent).toHaveURL(/\/login/);
  await agent.context().close();
});

test("no page holds a saved token or key", async ({ page }) => {
  for (const path of ["/whatsapp/setup", "/instagram/settings", "/facebook/settings"])
    expect(await (await page.request.get(path)).text()).not.toMatch(/made-for-tests-token|0123456789abcdef/);
});
