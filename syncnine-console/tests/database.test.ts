import { describe, expect, it } from "vitest";
import type { DatabaseClient } from "@/lib/db/client";
import { addMonths, subscriptionStatus } from "@/lib/db/functions";
import { schema } from "@/lib/db/schema";
import { addDays, dateIn } from "@/lib/db/shared";
import { admin, testConsole } from "./support/console";

const today = dateIn("Asia/Kolkata", new Date());
const shift = (days: number) => addDays(today, days);
const hash = "a".repeat(64);

/** What a function answers. Fails the test when it answers with an error. */
async function ask(db: DatabaseClient, name: string, args = {}) {
  const { data, error } = await db.rpc(name, args);
  expect(error, name).toBeNull();
  return data;
}
const refusal = async (db: DatabaseClient, name: string, args = {}) => (await db.rpc(name, args)).error?.message;

describe("a subscription's status", () => {
  const days = { grace_days: 7, reminder_days: 7 };
  const status = (free: string | null, paid: string | null, paused = false, cancelled: string | null = null) =>
    subscriptionStatus({ free_until: free, paid_until: paid, paused, cancelled_at: cancelled }, days, today);

  it("follows the paid and free dates", () => {
    expect(status(null, null)).toBe("unpaid");
    expect(status(shift(20), null)).toBe("trial");
    expect(status(null, shift(20))).toBe("active");
    expect(status(null, shift(7))).toBe("active");
    expect(status(null, shift(6))).toBe("due");
    expect(status(null, shift(0))).toBe("due");
    expect(status(null, shift(-1))).toBe("overdue");
    expect(status(null, shift(-7))).toBe("overdue");
    expect(status(null, shift(-8))).toBe("expired");
    expect(status(shift(-30), shift(20))).toBe("active");
    expect(status(shift(30), shift(20))).toBe("trial");
  });

  it("puts hand-set pauses and cancellations first", () => {
    expect(status(null, shift(20), true)).toBe("paused");
    expect(status(null, shift(20), true, new Date().toISOString())).toBe("cancelled");
  });
});

describe("a billing month", () => {
  it("ends on the same day, or the month's last when it is shorter", () => {
    expect(addMonths("2026-12-28", 1)).toBe("2027-01-28");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2026-10-31", 1)).toBe("2026-11-30");
  });
});

describe("from a new client to a paid month", () => {
  const { owner, admin: staff, server, nobody, row } = testConsole();
  let client = "";
  let invoice = "";
  let key = "";
  const view = async () => (await ask(staff, "client_overview", { id: client }))[0];
  const kinds = async () => (await staff.from("events").select("kind").eq("client_id", client).order("id")).data;

  it("starts with free days", async () => {
    client = await ask(staff, "add_client", {
      values: { name: "Customer 1", phone: "919800000001", cycle: "monthly", offer: false, free_until: shift(10) }
    });
    await ask(staff, "connect_workspace", { id: client, workspace: "bcdfghjkmn", licence_hash: hash });
    expect(await view()).toMatchObject({ status: "trial", covered_until: shift(10), workspace: "bcdfghjkmn" });
    expect(await view()).not.toHaveProperty("licence_hash");
  });

  it("needs a UPI ID and a price before a payment link, which only the owner sets", async () => {
    expect(await refusal(staff, "create_invoice", { client })).toBe("no UPI ID");
    expect((await staff.from("settings").update({ upi_id: "name@bank" }).eq("id", true).select("id")).data).toEqual([]);
    const upi = await owner.from("settings").update({ upi_id: "name@bank", monthly_price_paise: null }).eq("id", true);
    expect(upi.error).toBeNull();
    expect(await refusal(staff, "create_invoice", { client })).toBe("no price for this cycle");
    await owner.from("settings").update({ monthly_price_paise: 100000, yearly_price_paise: 1000000 }).eq("id", true);
    expect((await owner.from("settings").update({ upi_id: "not one" }).eq("id", true)).error?.code).toBe("23514");
  });

  it("makes one link at a time, for the period after the free days", async () => {
    invoice = await ask(staff, "create_invoice", { client });
    const link = row("invoices", invoice);
    expect(link).toMatchObject({
      number: 1,
      amount_paise: 100000,
      period_start: shift(11),
      period_end: addDays(addMonths(shift(11), 1), -1),
      status: "open"
    });
    key = link.access_key;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await refusal(staff, "create_invoice", { client })).toBe("a link is waiting");
    // Nobody changes a link's amount.
    expect((await staff.from("invoices").update({ amount_paise: 1 }).eq("id", invoice)).error?.code).toBe("42501");
  });

  it("shows the pay page and takes the client's word only with the right key", async () => {
    expect(await ask(server, "invoice_for_payment", { invoice, key: "b".repeat(64) })).toBeNull();
    const page = await ask(server, "invoice_for_payment", { invoice, key });
    expect(page).toMatchObject({
      client_name: "Customer 1",
      upi_id: "name@bank",
      amount_paise: 100000,
      plan_name: "Basic",
      payee_name: "AgentNine Studio"
    });
    expect(page).not.toHaveProperty("access_key");
    const claim = (utr: string, with_ = key) => ({ invoice, key: with_, utr });
    expect(await ask(server, "claim_invoice_paid", claim("123456789012", "b".repeat(64)))).toBeNull();
    expect(await refusal(server, "claim_invoice_paid", claim("12345"))).toBe("invalid reference");
    expect(await ask(server, "claim_invoice_paid", claim("123456789012"))).toBe("client_says_paid");
    // A second reference doesn't replace the first.
    expect(await ask(server, "claim_invoice_paid", claim("999999999999"))).toBe("client_says_paid");
    expect(row("invoices", invoice).utr).toBe("123456789012");
  });

  it("tells the client's SyncNine about the waiting link", async () => {
    expect(await ask(server, "licence_status", { hash: "c".repeat(64) })).toBeNull();
    expect(await ask(server, "licence_status", { hash })).toEqual({
      status: "trial",
      covered_until: shift(10),
      pauses_after: shift(17),
      invoice_id: invoice,
      invoice_key: key,
      invoice_status: "client_says_paid"
    });
    expect((await view()).licence_checked_at).not.toBeNull();
  });

  it("marks it paid once, from the end of the free days", async () => {
    const until = await ask(staff, "mark_invoice_paid", { invoice });
    expect(until).toBe(addDays(addMonths(shift(11), 1), -1));
    expect(await ask(staff, "mark_invoice_paid", { invoice })).toBe(until);
    expect(await view()).toMatchObject({ status: "active", paid_until: until });
    expect((await view()).last_paid_at).toBe(row("invoices", invoice).paid_at);
    expect(row("invoices", invoice).marked_by).toBe(admin);
    expect(await kinds()).toEqual(
      ["client_added", "workspace_made", "link_made", "client_says_paid", "marked_paid"].map((kind) => ({ kind }))
    );
    expect(await ask(server, "licence_status", { hash })).toMatchObject({ status: "active", invoice_id: null });
    expect(await ask(staff, "cancel_invoice", { invoice })).toBe(false);
  });

  it("starts a lapsed client's next period today, and a late one's where it ended", async () => {
    const add = (name: string, paid: string) =>
      ask(staff, "add_client", { values: { name, cycle: "yearly", offer: false, paid_until: paid } });
    const lapsed = await ask(staff, "create_invoice", { client: await add("Lead 004", shift(-8)) });
    expect(row("invoices", lapsed)).toMatchObject({ amount_paise: 1000000, period_start: today, number: 2 });
    const late = await ask(staff, "create_invoice", { client: await add("Lead 005", shift(-7)) });
    expect(row("invoices", late)).toMatchObject({ period_start: shift(-6), number: 3 });
  });

  it("pauses, cancels and reopens, and cancelling ends a waiting link", async () => {
    await ask(staff, "pause_client", { id: client, pause: true });
    expect((await view()).status).toBe("paused");
    await ask(staff, "pause_client", { id: client, pause: false });
    const link = await ask(staff, "create_invoice", { client });
    await ask(staff, "cancel_client", { id: client, cancel: true });
    expect((await view()).status).toBe("cancelled");
    expect(row("invoices", link).status).toBe("cancelled");
    expect(await refusal(staff, "mark_invoice_paid", { invoice: link })).toBe("invoice cancelled");
    expect(await refusal(staff, "create_invoice", { client })).toBe("client cancelled");
    await ask(staff, "cancel_client", { id: client, cancel: false });
    expect((await view()).status).toBe("active");
    expect((await kinds())?.slice(-6).map(({ kind }) => kind)).toEqual([
      "paused",
      "resumed",
      "link_made",
      "cancelled",
      "link_cancelled",
      "reopened"
    ]);
  });

  it("notes changed details and dates apart", async () => {
    const values = { name: "Customer 1", cycle: "monthly", offer: false, free_until: null, paid_until: shift(3) };
    await ask(staff, "save_client", { id: client, values });
    await ask(staff, "save_client", { id: client, values: { ...values, notes: "Calls on Mondays" } });
    const { data } = await staff
      .from("events")
      .select("kind, detail, staff(name)")
      .order("id", { ascending: false })
      .limit(2);
    expect(data).toEqual([
      { kind: "details_changed", detail: "", staff: { name: "Admin" } },
      { kind: "dates_changed", detail: `Free until none, paid until ${shift(3)}`, staff: { name: "Admin" } }
    ]);
    expect((await view()).status).toBe("due");
  });

  it("finds clients by status and by name, with odd letters as themselves", async () => {
    const names = async (which: object) =>
      (await ask(staff, "client_overview", which)).map((found: { name: string }) => found.name);
    expect(await names({})).toEqual(["Customer 1", "Lead 004", "Lead 005"]);
    expect(await names({ statuses: ["due"] })).toEqual(["Customer 1"]);
    expect(await names({ search: "LEAD" })).toEqual(["Lead 004", "Lead 005"]);
    expect(await names({ search: "%" })).toEqual([]);
    expect(await names({ limit: 1 })).toEqual(["Customer 1"]);
  });

  it("shows nothing to someone who isn't signed in", async () => {
    for (const table of ["clients", "invoices", "settings", "staff", "events"])
      expect((await nobody.from(table).select("*")).error?.code, table).toBe("42501");
    for (const name of Object.keys(schema.functions)) expect((await nobody.rpc(name)).error?.code, name).toBe("42501");
  });

  it("keeps passwords, sessions and clients' keys from the team, and deletes nothing", async () => {
    for (const table of ["accounts", "sessions", "links", "visitor_hits"])
      expect((await owner.from(table).select("*")).error?.code, table).toBe("42501");
    for (const name of ["invoice_for_payment", "claim_invoice_paid", "licence_status", "add_account", "make_link"])
      expect((await owner.rpc(name)).error?.code, name).toBe("42501");
    for (const table of ["clients", "invoices", "events", "settings"])
      expect((await owner.from(table).delete().is("id", null)).error?.code, table).toBe("42501");
    expect((await owner.from("clients").insert({ name: "Mine" })).error?.code).toBe("42501");
    expect((await owner.from("clients").update({ paid_until: "2099-01-01" }).eq("id", client)).error?.code).toBe(
      "42501"
    );
  });
});

describe("the launch offer", () => {
  const { engine, owner, admin: staff, server, row } = testConsole();
  engine.update("settings", { upi_id: "name@bank" }, "1");
  const add = (name: string, offer = true, cycle = "monthly") =>
    staff.rpc("add_client", { values: { name, offer, cycle } });
  const save = (id: string, values: object) =>
    staff.rpc("save_client", { id, values: { name: "Offer", cycle: "monthly", offer: true, ...values } });
  const used = async () =>
    (await staff.from("clients").select("id", { count: "exact", head: true }).eq("offer", true)).count;
  const lastEvent = async (client: string) =>
    (
      await staff
        .from("events")
        .select("kind, detail")
        .eq("client_id", client)
        .like("kind", "offer%")
        .order("id", { ascending: false })
        .limit(1)
    ).data?.[0];
  let first = "";

  it("starts at 3,499 a month with 20% off for 20 clients", async () => {
    const { data } = await staff
      .from("settings")
      .select("monthly_price_paise, yearly_price_paise, offer_percent, offer_places")
      .maybeSingle();
    expect(data).toEqual({
      monthly_price_paise: 349900,
      yearly_price_paise: null,
      offer_percent: 20,
      offer_places: 20
    });
  });

  it("charges a client on the offer 2,799 and keeps the full price on the link", async () => {
    first = (await add("Offer 1")).data;
    const link = row("invoices", await ask(staff, "create_invoice", { client: first }));
    const prices = { amount_paise: 279900, list_price_paise: 349900, discount_percent: 20 };
    expect(link).toMatchObject(prices);
    expect(await ask(server, "invoice_for_payment", { invoice: link.id, key: link.access_key })).toMatchObject(prices);
    const full = (await add("Full price", false)).data;
    expect(row("invoices", await ask(staff, "create_invoice", { client: full }))).toMatchObject({
      amount_paise: 349900,
      list_price_paise: 349900,
      discount_percent: 0
    });
  });

  it("is for monthly billing only", async () => {
    expect((await add("Yearly", true, "yearly")).error?.message).toContain("offer_is_monthly");
    expect((await save(first, { cycle: "yearly" })).error?.code).toBe("23514");
    expect(row("clients", first).cycle).toBe("monthly");
  });

  it("gives 20 places and refuses the 21st client, new or old", async () => {
    for (let number = 2; number <= 20; number += 1) expect((await add(`Offer ${number}`)).error).toBeNull();
    expect((await add("Offer 21")).error?.message).toBe("no places left");
    const later = (await add("Offer 21", false)).data;
    expect((await save(later, {})).error?.message).toBe("no places left");
    // Saving someone who already has a place still works.
    expect((await save(first, { notes: "x" })).error).toBeNull();
    expect(await used()).toBe(20);
  });

  it("opens a place when a client cancels, and reopening doesn't take it back", async () => {
    await ask(staff, "cancel_client", { id: first, cancel: true });
    expect(await used()).toBe(19);
    expect(await lastEvent(first)).toEqual({ kind: "offer_ended", detail: "" });
    // Someone who has left can't hold a place.
    expect((await save(first, {})).error).toBeNull();
    expect(await used()).toBe(19);
    expect((await add("Next client")).error).toBeNull();
    await ask(staff, "cancel_client", { id: first, cancel: false });
    expect(row("clients", first).offer).toBe(false);
    expect((await save(first, {})).error?.message).toBe("no places left");
    expect(await used()).toBe(20);
  });

  it("lets the owner add places or stop the offer without taking it from anyone", async () => {
    const places = (db: DatabaseClient, count: number) =>
      db.from("settings").update({ offer_places: count }).eq("id", true).select("offer_places");
    expect((await places(staff, 50)).data).toEqual([]);
    expect((await places(owner, 21)).data).toEqual([{ offer_places: 21 }]);
    expect((await save(first, {})).error).toBeNull();
    expect(await lastEvent(first)).toEqual({ kind: "offer_given", detail: "20% off" });
    expect((await places(owner, 0)).data).toEqual([{ offer_places: 0 }]);
    expect((await add("Too late")).error?.message).toBe("no places left");
    expect((await owner.from("settings").update({ offer_percent: 0 }).eq("id", true)).error?.code).toBe("23514");
    expect(await used()).toBe(21);
  });
});
