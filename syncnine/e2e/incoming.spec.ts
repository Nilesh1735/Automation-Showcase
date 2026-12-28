import { randomUUID } from "node:crypto";
import { expect, open, site, test } from "./app";
import { verifyToken } from "./sample";

test.use({ topic: "incoming" });
const now = () => Math.floor(Date.now() / 1000);

test("Meta can check the address, and only with the right token and signature", async ({ business }) => {
  const check = (token: string) =>
    fetch(
      `${site}/api/webhooks/meta/${business.name}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`
    );
  expect(await (await check(verifyToken)).text()).toBe("12345");
  expect((await check("wrong")).status).toBe(403);
  expect(await business.text("919855550000", "Nobody", "price", {}, undefined, "wrong secret")).toBe(401);
  expect(await business.row("contacts", { external_id: "919855550000" })).toBeUndefined();
});

test("a new customer's 'price' is answered once, and becomes a lead", async ({ business }) => {
  const id = `wamid.${randomUUID()}`;
  // Meta sometimes delivers the same message twice.
  for (let time = 0; time < 2; time += 1)
    expect(await business.text("919855550001", "Customer 905", "What is the price?", {}, id)).toBe(200);
  expect((await business.rows("messages")).filter((row) => row.meta_id === id)).toHaveLength(1);
  const leads = (await business.rows("leads")).filter((lead) => lead.phone === "919855550001");
  expect(leads).toHaveLength(1);
  expect(leads[0]).toMatchObject({ source: "keyword", assignee: expect.any(String), follow_up_on: expect.any(String) });
  const answers = await business.calls("919855550001", "Our set menu", business.numbers.phone);
  expect(answers).toHaveLength(1);
});

test("a new message shows in an open inbox without a reload", async ({ page, business }) => {
  await open(page, "/whatsapp/chat");
  await business.text("919855550002", "Customer 906", "Is there parking?");
  // The live link on a built copy; every 30 seconds in `next dev`, which has none.
  await expect(page.locator(".anc-inbox-list")).toContainText("Customer 906", {
    timeout: process.env.E2E_SITE ? 6000 : 40_000
  });
});

test("ads and lead links bring leads", async ({ page, business }) => {
  await business.text("919855550003", "Customer 907", "Hi", {
    referral: {
      source_url: "https://fb.me/x",
      source_id: "120",
      source_type: "ad",
      headline: "Winter offer",
      body: "Book"
    }
  });
  const fromAd = await business.row("leads", { phone: "919855550003" });
  expect(fromAd).toMatchObject({ source: "ad", source_detail: expect.stringContaining("Winter offer") });
  await open(page, "/leads/settings");
  const link = page.locator("main code").filter({ hasText: /^https:\/\/wa\.me\/.*Q2W3E/ });
  const text = new URL((await link.first().textContent()) ?? "").searchParams.get("text") ?? "";
  await business.text("919855550004", "Customer 908", text);
  expect(await business.row("leads", { phone: "919855550004" })).toMatchObject({ source: "link" });
});

test("a filled form becomes a lead with its answers", async ({ page, business }) => {
  await open(page, "/whatsapp/flows");
  const send = page
    .locator("main form")
    .filter({ has: page.getByLabel("Button", { exact: true }) })
    .last();
  await send.getByLabel("Number with country code").fill("919800000003");
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(async () => (await business.rows("flow_sessions")).length).toBe(1);
  const token = (await business.rows("flow_sessions"))[0]?.token;
  const response_json = JSON.stringify({ flow_token: token, field_1: "2026-12-31", field_2: "4" });
  const nfm_reply = { name: "flow", body: "Sent", response_json };
  await business.message("919800000003", "Customer 3", {
    type: "interactive",
    interactive: { type: "nfm_reply", nfm_reply }
  });
  await expect.poll(async () => (await business.rows("flow_sessions"))[0]?.status).toBe("completed");
  expect(await business.row("leads", { phone: "919800000003" })).toBeDefined();
});

test("STOP opts a person out", async ({ business }) => {
  await business.text("919855550006", "Customer 910", "STOP");
  expect(await business.row("contacts", { external_id: "919855550006" })).toMatchObject({ opted_out: 1 });
});

test("a photo from a customer is kept and shown", async ({ page, business }) => {
  const image = { id: `777${now()}`, mime_type: "image/png" };
  await business.message("919855550007", "Customer 911", { type: "image", image });
  await expect
    .poll(async () => (await business.rows("messages")).findLast((row) => row.kind === "image")?.media)
    .toContain("whatsapp/in/");
  await open(page, "/whatsapp/chat");
  await page.locator(".anc-inbox-list a").filter({ hasText: "Customer 911" }).first().click();
  const photo = page.locator(".anc-chat-log img").first();
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test("delivered and read marks never go backwards", async ({ business }) => {
  const id = `wamid.${randomUUID()}`;
  await business.text("919855550001", "Customer 905", "price again", {}, id);
  const sent = (await business.rows("messages")).findLast((row) => row.direction === "out" && row.status === "sent");
  for (const status of ["delivered", "read", "delivered"])
    await business.whatsapp({
      statuses: [{ id: sent?.meta_id, status, timestamp: String(now()), recipient_id: "919855550001" }]
    });
  expect(await business.row("messages", { id: sent?.id ?? "" })).toMatchObject({ status: "read" });
});

test("comments that match a rule get both replies and become leads", async ({ business }) => {
  const own = business.numbers;
  const onInstagram = { id: `IGC${own.own}`, text: "How much?", from: { id: "91001", username: "customer_911" } };
  for (let time = 0; time < 2; time += 1)
    await business.hook({
      object: "instagram",
      entry: [
        {
          id: own.instagram,
          time: now(),
          changes: [{ field: "comments", value: { ...onInstagram, media: { id: "17900000000000001" } } }]
        }
      ]
    });
  expect(await business.calls(`IGC${own.own}`)).toHaveLength(2);
  const value = {
    item: "comment",
    verb: "add",
    comment_id: `FBC${own.own}`,
    post_id: `${own.page}_1`,
    parent_id: `${own.page}_1`,
    message: "Can I book a table?",
    from: { id: "92001", name: "Customer 912" },
    created_time: now()
  };
  await business.hook({ object: "page", entry: [{ id: own.page, time: now(), changes: [{ field: "feed", value }] }] });
  expect(await business.calls(`FBC${own.own}`)).toHaveLength(2);
  const channels = (await business.rows("leads")).map((lead) => lead.channel);
  expect(channels.filter((channel) => channel === "instagram")).toHaveLength(1);
  expect(channels.filter((channel) => channel === "facebook")).toHaveLength(1);
});

test("direct messages arrive from Instagram and Messenger", async ({ business }) => {
  const { instagram, page } = business.numbers;
  for (const [object, id, text] of [
    ["instagram", instagram, "Hi from Instagram"],
    ["page", page, "Hi from Messenger"]
  ] as const) {
    const message = { mid: randomUUID(), text };
    const messaging = [{ sender: { id: "93001" }, recipient: { id }, timestamp: Date.now(), message }];
    await business.hook({ object, entry: [{ id, time: now(), messaging }] });
    expect(await business.row("messages", { body: text })).toMatchObject({ direction: "in" });
  }
});
