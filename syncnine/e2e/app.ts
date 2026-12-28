import { createHmac, randomInt, randomUUID } from "node:crypto";
import { type Browser, test as base, expect, type Locator, type Page } from "@playwright/test";
import { appSecret, type Numbers, numbers, password, sampleBusiness } from "./sample";

/** Where the tests run: the dev server playwright.config.ts starts, or another copy (a built one) named here. */
export const site = process.env.E2E_SITE ?? "http://127.0.0.1:3011";
const meta = process.env.E2E_META ?? "http://127.0.0.1:3021";
export const studioKey = "made-for-tests-studio-key-0000000000000000";
const cronSecret = "made-for-tests-cron-secret-0000000000000";

/** The Studio's own calls (src/app/api/studio), as the Console and the backup tool make them. */
export async function call(ask: object) {
  const response = await fetch(`${site}/api/studio`, {
    method: "POST",
    headers: { authorization: `Bearer ${studioKey}`, "content-type": "application/json" },
    body: JSON.stringify(ask)
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

/** Every page behind the sign-in. */
export const appPages = [
  "/leads",
  "/leads/follow-ups",
  "/leads/settings",
  "/leads/0b6f8a9e-3c1d-4f6a-9b2e-7d5c4a3b2a10",
  "/whatsapp/chat",
  "/whatsapp/direct",
  "/whatsapp/campaigns",
  "/whatsapp/rules",
  "/whatsapp/templates",
  "/whatsapp/flows",
  "/whatsapp/setup",
  "/instagram/messages",
  "/instagram/comments",
  "/instagram/content",
  "/instagram/collabs",
  "/instagram/rules",
  "/instagram/settings",
  "/facebook/messages",
  "/facebook/comments",
  "/facebook/rules",
  "/facebook/settings",
  "/posts/cross-post",
  "/posts/calendar",
  "/team"
];

type Row = Record<string, string | number | null>;
type Call = { method: string; path: string; query: Record<string, string>; sent: Record<string, unknown> | null };

/** Any address, so each person's sign-in tries are counted apart. */
const network = () => ({ "cf-connecting-ip": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });

export async function newPage(browser: Browser, problems: string[]) {
  const context = await browser.newContext({ baseURL: site, extraHTTPHeaders: network() });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => problems.push(`${page.url()} ${error.message}`));
  page.on("console", (line) => {
    if (line.type() === "error") problems.push(`${page.url()} ${line.text()} ${line.location().url}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
  });
  return page;
}

export async function signIn(page: Page, email: string, secret = password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/whatsapp\/chat/);
}

/** Opens a page and waits until its content is there. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".anc-skeleton")).toHaveCount(0);
}

type Within = { getByRole: Page["getByRole"]; locator: Page["locator"] };
/** The form with this button. */
export function form(page: Page, button: string | RegExp, within: Within = page.locator("main")) {
  return within
    .locator("form")
    .filter({ has: page.getByRole("button", { name: button, exact: typeof button === "string" }) })
    .first();
}
/** The form that sits in the section with this heading id. */
export const section = (page: Page, id: string) => page.locator("section").filter({ has: page.locator(`#${id}`) });

/** Presses a form's button and waits for the page to say this. */
export async function press(page: Page, inside: Locator, button: string | RegExp, says: RegExp) {
  await inside
    .getByRole("button", { name: button, exact: typeof button === "string" })
    .first()
    .click();
  await expect(
    page.locator('main [role="status"], main [role="alert"]').filter({ hasText: says }).first()
  ).toBeVisible();
}

export class Business {
  constructor(
    readonly name: string,
    readonly numbers: Numbers
  ) {}

  /** A table's rows, as they are kept. */
  async rows(table: string): Promise<Row[]> {
    const found: Row[] = [];
    for (let after: number | null = 0; after !== null; ) {
      const page: { rows: Row[]; next: number | null } = await call({ do: "page", database: this.name, table, after });
      found.push(...page.rows);
      after = page.next;
    }
    return found;
  }
  async row(table: string, wanted: Row): Promise<Row | undefined> {
    const rows = await this.rows(table);
    return rows.findLast((row) => Object.entries(wanted).every(([name, value]) => row[name] === value));
  }

  /** What SyncNine asked of Meta that mentions all of these. */
  async calls(...texts: string[]): Promise<Call[]> {
    const url = new URL("/calls", meta);
    for (const text of texts) url.searchParams.append("with", text);
    return (await fetch(url)).json();
  }

  /** One minute's run of the scheduler. */
  async tick() {
    const response = await fetch(`${site}/api/cron/tick`, {
      method: "POST",
      headers: { authorization: `Bearer ${cronSecret}`, "x-workspace": this.name }
    });
    expect(response.status).toBe(200);
  }

  /** An update from Meta, signed as Meta signs it. Answers the status. */
  async hook(payload: object, secret = appSecret) {
    const body = JSON.stringify(payload);
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    const response = await fetch(`${site}/api/webhooks/meta/${this.name}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` },
      body
    });
    return response.status;
  }
  /** Something from WhatsApp: messages or statuses. */
  whatsapp(value: object, secret?: string) {
    const metadata = { phone_number_id: this.numbers.phone };
    const changes = [{ field: "messages", value: { messaging_product: "whatsapp", metadata, ...value } }];
    return this.hook({ object: "whatsapp_business_account", entry: [{ id: this.numbers.account, changes }] }, secret);
  }
  message(from: string, name: string, more: object, id = `wamid.${randomUUID()}`, secret?: string) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const contacts = [{ profile: { name }, wa_id: from }];
    return this.whatsapp({ contacts, messages: [{ from, id, timestamp, ...more }] }, secret);
  }
  text(from: string, name: string, body: string, more: object = {}, id?: string, secret?: string) {
    return this.message(from, name, { type: "text", text: { body }, ...more }, id, secret);
  }
}

/** The smallest picture there is, for posts that already have one. */
const greySquare = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaGj4DwADhAIAjy3TJgAAAABJRU5ErkJggg==",
  "base64"
);
const letters = "bcdfghjkmnpqrstvwxz23456789";
export const newName = () => Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join("");

type Shared = {
  /** Each file sets its own, which gives it a worker, and so a business, of its own. */
  topic: string;
  business: Business;
  people: { owner: string; agent: string };
  owner: Page;
  problems: string[];
};

/**
 * Each file of tests gets a business of its own, full of sample work, and its owner signed in. The tests in a file run
 * one after another; files run side by side.
 */
export const test = base.extend<{ page: Page; quiet: undefined }, Shared>({
  topic: ["", { scope: "worker", option: true }],
  problems: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads what a fixture needs from here.
    async ({}, use) => {
      await use([]);
    },
    { scope: "worker" }
  ],
  people: [{ owner: "", agent: "" }, { scope: "worker" }],
  business: [
    async ({ people, topic: _ }, use) => {
      const ids = numbers();
      const { tables, files, owner, agent } = await sampleBusiness(ids);
      Object.assign(people, { owner: owner.email, agent: agent.email });
      const name = newName();
      // As a backup goes back in.
      await call({ do: "start restore", database: name });
      for (const [table, rows] of Object.entries(tables))
        for (let at = 0; at < rows.length; at += 200)
          await call({ do: "put back", database: name, table, rows: rows.slice(at, at + 200) });
      for (const path of files) {
        const size = greySquare.length;
        const { address } = await call({ do: "upload", database: name, path, size, type: "image/png" });
        expect((await fetch(address, { method: "PUT", body: greySquare })).status).toBe(201);
      }
      await call({ do: "end restore", database: name });
      await use(new Business(name, ids));
    },
    { scope: "worker", timeout: 60_000 }
  ],
  owner: [
    async ({ browser, business: _, people, problems }, use) => {
      const page = await newPage(browser, problems);
      await signIn(page, people.owner);
      await use(page);
      await page.context().close();
    },
    { scope: "worker", timeout: 60_000 }
  ],
  page: async ({ owner }, use) => {
    await use(owner);
  },
  /** Fails a test that left an error in the browser. */
  quiet: [
    async ({ problems }, use) => {
      problems.length = 0;
      await use(undefined);
      expect(problems).toEqual([]);
    },
    { auto: true }
  ]
});
export { expect };
