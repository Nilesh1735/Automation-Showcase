import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The real server code on a database in a temporary folder, as in `next dev`. The browser and SyncNine are stood in. */
const jar = vi.hoisted(() => new Map<string, string>());
/** Each try comes from its own network, so the limit on tries stays out of the way. */
const network = vi.hoisted(() => ({ last: 0, one: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name))
  }),
  headers: async () => new Headers({ "cf-connecting-ip": network.one || `192.0.2.${++network.last % 250}` })
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const key = "k".repeat(64);
const folders = [mkdtempSync(join(tmpdir(), "console-")), mkdtempSync(join(tmpdir(), "console-"))] as const;
const databases = Symbol.for("agentnine.localDatabases");
const forgetDatabases = () =>
  ((globalThis as Record<symbol, unknown>)[databases] as Map<string, unknown> | undefined)?.clear();

process.env.LOCAL_DATA = folders[0];
process.env.STUDIO_KEY = key;
process.env.SITE_URL = "https://console.test";
process.env.SYNCNINE_URL = "https://syncnine.test";

import { changePasswordAction, choosePasswordAction, signInAction, signOutAction } from "@/app/actions/auth";
import {
  addClientAction,
  cancelClientAction,
  makeWorkspaceAction,
  pauseClientAction,
  saveClientAction,
  signInLinkAction
} from "@/app/actions/clients";
import { cancelLinkAction, markPaidAction, newPaymentLinkAction } from "@/app/actions/invoices";
import { claimPaidAction } from "@/app/actions/pay";
import { saveSettingsAction } from "@/app/actions/settings";
import { GET as health } from "@/app/api/health/route";
import { GET as licence } from "@/app/api/licence/route";
import { POST } from "@/app/api/studio/route";
import { sha256Hex } from "@/lib/crypto";
import { serviceClient } from "@/lib/db/server";
import { resetLocalHits } from "@/lib/limiter";
import { requireStaff } from "@/lib/staff";
import { putDatabaseBack, readDatabase, studio } from "../scripts/backup.mjs";

const call = studio("https://console.test", key, (address: string | URL | Request, init?: RequestInit) =>
  POST(new Request(address, init))
);
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const none = { error: "" };
/** Where a server action sends the browser, or what it answers. */
const result = async (run: Promise<unknown>) => {
  try {
    return await run;
  } catch (error) {
    const digest = String((error as { digest?: string }).digest);
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";")[2] : Promise.reject(error);
  }
};
type Action = (state: typeof none, form: FormData) => Promise<unknown>;
const press = (action: Action, values: Record<string, string>) => result(action(none, form(values)));
const linkKey = (link: string) => new URL(link).searchParams.get("key") ?? "";
const row = async (table: string, id: string) =>
  (await serviceClient().from(table).select("*").eq("id", id).maybeSingle()).data as Record<string, unknown>;

/** SyncNine's /api/studio, by what it was asked. */
const syncnine = {
  asked: [] as Record<string, string>[],
  answers: {} as Record<string, () => Response>
};
vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
  expect(address).toBe("https://syncnine.test/api/studio");
  expect(init.headers).toMatchObject({ Authorization: `Bearer ${key}` });
  const ask = JSON.parse(String(init.body));
  syncnine.asked.push(ask);
  const answer = syncnine.answers[ask.do];
  if (!answer) throw new TypeError("fetch failed");
  return answer();
});

beforeEach(() => {
  resetLocalHits();
  network.one = "";
  syncnine.asked = [];
  syncnine.answers = {
    make: () =>
      Response.json({ workspace: "bcdfghjkmn", link: "https://syncnine.test/password?key=abc" }, { status: 201 }),
    link: () => Response.json({ link: "https://syncnine.test/password?key=new" }),
    "check in": () => Response.json({ status: "paused" })
  };
});
afterAll(() => {
  forgetDatabases();
  for (const folder of folders) {
    try {
      rmSync(folder, { recursive: true });
    } catch {
      // Windows keeps an open database's file until the process ends. It's in the temporary folder.
    }
  }
});

const client = { name: "Customer 1", contact_name: "Lead 004", phone: "91 98765 43210", cycle: "monthly" };
let id = "";

describe("the first sign-in", () => {
  it("has no database and lets nobody in before the Studio makes a link", async () => {
    expect((await call({ do: "list" })).databases).toEqual([]);
    expect(await press(signInAction, { email: "owner@example.com", password: "a long password" })).toMatchObject({
      error: expect.stringContaining("Sign-in is busy")
    });
    // Nothing is wrong with it, so a first deploy counts as working.
    expect((await health()).status).toBe(200);
  });

  it("needs the Studio's key", async () => {
    const ask = (headers: HeadersInit) =>
      POST(new Request("https://console.test/api/studio", { method: "POST", headers, body: '{"do":"list"}' }));
    expect((await ask({})).status).toBe(403);
    expect((await ask({ authorization: `Bearer ${"x".repeat(64)}` })).status).toBe(403);
    vi.stubEnv("STUDIO_KEY", "");
    expect((await ask({ authorization: "Bearer " })).status).toBe(403);
    vi.unstubAllEnvs();
  });

  it("starts from a link that works once, then with the email and password", async () => {
    await expect(call({ do: "sign-in link", email: "owner@example.com" })).rejects.toThrow("Give their name");
    const { link } = await call({ do: "sign-in link", email: "Owner@example.com", name: "Owner" });
    expect(await press(choosePasswordAction, { key: linkKey(link), password: "short", repeat: "short" })).toMatchObject(
      {
        error: "Use at least 10 characters."
      }
    );
    const chosen = { key: linkKey(link), password: "a long password", repeat: "a long password" };
    expect(await press(choosePasswordAction, chosen)).toBe("/");
    expect(await requireStaff()).toMatchObject({ email: "owner@example.com", name: "Owner", role: "owner" });
    expect(await press(choosePasswordAction, chosen)).toMatchObject({ error: expect.stringContaining("ended") });

    expect(await result(signOutAction())).toBe("/login");
    expect(await result(requireStaff())).toBe("/login");
    expect(await press(signInAction, { email: "owner@example.com", password: "a wrong password" })).toMatchObject({
      error: expect.stringContaining("match")
    });
    expect(await press(signInAction, { email: "owner@example.com", password: "a long password" })).toBe("/");
  });

  it("keeps a session made up elsewhere out, and one a person signed out of", async () => {
    const kept = new Map(jar);
    const [name = "", value = ""] = [...jar][0] ?? [];
    jar.set(name, `${value.slice(0, -1)}${value.endsWith("0") ? "1" : "0"}`);
    expect(await result(requireStaff())).toBe("/login");
    jar.set(name, value);
    await result(signOutAction());
    for (const [cookie, old] of kept) jar.set(cookie, old);
    expect(await result(requireStaff())).toBe("/login");
    await press(signInAction, { email: "owner@example.com", password: "a long password" });
  });

  it("gives a new link to someone who forgot their password, and lets them change it", async () => {
    const { link } = await call({ do: "sign-in link", email: "owner@example.com" });
    expect(link).toMatch(/^https:\/\/console\.test\/password\?key=/);
    expect((await serviceClient().from("staff").select("name")).data).toEqual([{ name: "Owner" }]);
    const passwords = { password: "another password", repeat: "another password" };
    expect(await press(changePasswordAction, { current: "wrong", ...passwords })).toMatchObject({
      error: "Your current password isn't right."
    });
    expect(await press(changePasswordAction, { current: "a long password", ...passwords })).toMatchObject({
      done: expect.stringContaining("changed")
    });
    expect(await requireStaff()).toMatchObject({ name: "Owner" });
  });

  it("stops a network after five wrong tries in a minute", async () => {
    network.one = "198.51.100.7";
    const wrong = () => press(signInAction, { email: "owner@example.com", password: "a wrong password" });
    for (let tries = 0; tries < 5; tries += 1)
      expect(await wrong()).toMatchObject({ error: expect.stringContaining("match") });
    resetLocalHits();
    expect(await wrong()).toMatchObject({ error: expect.stringContaining("Too many tries") });
  });
});

describe("a client", () => {
  it("is added and changed, with the problem named when something is off", async () => {
    expect(await press(addClientAction, { ...client, name: "" })).toMatchObject({ error: "Enter the business name." });
    expect(await press(addClientAction, { ...client, phone: "12" })).toMatchObject({
      error: expect.stringContaining("country code")
    });
    expect(await press(addClientAction, { ...client, cycle: "yearly", offer: "on" })).toMatchObject({
      error: expect.stringContaining("monthly billing")
    });
    const page = String(await press(addClientAction, { ...client, offer: "on" }));
    id = page.replace("/clients/", "");
    expect(await row("clients", id)).toMatchObject({ name: "Customer 1", phone: "919876543210", offer: true });
    const saved = await press(saveClientAction, { ...client, client: id, offer: "on", notes: "Calls on Mondays" });
    expect(saved).toMatchObject({ done: "Saved." });
    expect(await row("clients", id)).toMatchObject({ notes: "Calls on Mondays", offer: true });
    // Without a SyncNine there is nothing to tell.
    expect(syncnine.asked).toEqual([]);
  });

  it("gets their own SyncNine, with a link to send them", async () => {
    const make = { client: id, person: "Lead 004", email: "Lead@example.com" };
    syncnine.answers.make = () => Response.json({ error: "taken" }, { status: 409 });
    expect(await press(makeWorkspaceAction, make)).toMatchObject({
      error: expect.stringContaining("already signs in")
    });
    syncnine.answers.make = undefined as never;
    expect(await press(makeWorkspaceAction, make)).toMatchObject({ error: expect.stringContaining("didn't answer") });
    expect((await row("clients", id)).workspace).toBeNull();

    syncnine.answers.make = () =>
      Response.json({ workspace: "bcdfghjkmn", link: "https://syncnine.test/password?key=abc" }, { status: 201 });
    const made = (await press(makeWorkspaceAction, make)) as { link: string; send: string };
    expect(made.link).toBe("https://syncnine.test/password?key=abc");
    expect(made.send).toContain("https://wa.me/919876543210?text=Hi%20Lead%20004");
    const ask = syncnine.asked.findLast((sent) => sent.do === "make");
    expect(ask).toMatchObject({ client: id, business: "Customer 1", name: "Lead 004", email: "lead@example.com" });
    const kept = await row("clients", id);
    expect(kept.workspace).toBe("bcdfghjkmn");
    // The Console keeps the licence's hash, never the licence.
    expect(kept.licence_hash).toBe(await sha256Hex(ask?.licence ?? ""));
    expect(JSON.stringify(await readDatabase(call, "console"))).not.toContain(ask?.licence);

    expect(await press(makeWorkspaceAction, make)).toMatchObject({ error: expect.stringContaining("already have") });
    expect(await press(signInLinkAction, { client: id })).toMatchObject({
      link: "https://syncnine.test/password?key=new"
    });

    const check = await licence(
      new Request("https://console.test/api/licence", { headers: { authorization: `Bearer ${ask?.licence}` } })
    );
    expect(await check.json()).toEqual({ status: "unpaid", covered_until: null, pauses_after: null, pay_url: null });
  });

  it("pays by link: made, claimed, checked, and their SyncNine told at once", async () => {
    expect(await press(newPaymentLinkAction, { client: id })).toMatchObject({
      error: expect.stringContaining("UPI ID")
    });
    const settings = {
      plan_name: "Basic",
      seller_name: "AgentNine Studio",
      monthly_price: "3,499",
      yearly_price: "",
      upi_id: "name@bank",
      grace_days: "7",
      reminder_days: "7",
      offer_percent: "20",
      offer_places: "20"
    };
    expect(await press(saveSettingsAction, { ...settings, upi_id: "nothing" })).toMatchObject({
      error: expect.stringContaining("UPI ID")
    });
    expect(await press(saveSettingsAction, settings)).toMatchObject({ done: expect.stringContaining("Saved") });
    expect(await press(newPaymentLinkAction, { client: id })).toMatchObject({ done: expect.stringContaining("made") });
    expect(await press(newPaymentLinkAction, { client: id })).toMatchObject({
      error: expect.stringContaining("waiting")
    });

    const { data: links } = await serviceClient().from("invoices").select("id, access_key, amount_paise");
    const [link] = links ?? [];
    expect(link?.amount_paise).toBe(279900);
    const claim = { invoice: link?.id, key: link?.access_key, utr: "1234 5678 9012" };
    expect(await press(claimPaidAction, { ...claim, key: "b".repeat(64) })).toMatchObject({
      error: "This payment link isn't valid."
    });
    expect(await press(claimPaidAction, { ...claim, utr: "123" })).toMatchObject({
      error: expect.stringContaining("12-digit")
    });
    expect(await press(claimPaidAction, claim)).toMatchObject({ done: expect.stringContaining("Thanks") });
    expect(await row("invoices", link?.id)).toMatchObject({ status: "client_says_paid", utr: "123456789012" });

    syncnine.asked = [];
    expect(await press(markPaidAction, { invoice: link?.id })).toMatchObject({
      done: expect.stringContaining("Paid until")
    });
    expect(syncnine.asked).toEqual([{ do: "check in", workspace: "bcdfghjkmn" }]);
    expect(await press(cancelLinkAction, { invoice: link?.id })).toMatchObject({
      error: expect.stringContaining("already paid")
    });
  });

  it("is paused and cancelled here, also when their SyncNine can't be told", async () => {
    expect(await press(pauseClientAction, { client: id, pause: "true" })).toMatchObject({
      done: "Paused. Their SyncNine has stopped sending."
    });
    expect((await row("clients", id)).paused).toBe(true);
    syncnine.answers = {};
    expect(await press(pauseClientAction, { client: id, pause: "false" })).toMatchObject({ done: "Resumed." });
    expect(await press(pauseClientAction, { client: id, pause: "true" })).toMatchObject({
      done: expect.stringContaining("within the hour")
    });
    expect(await press(cancelClientAction, { client: id, cancel: "true" })).toMatchObject({ done: "Cancelled." });
    expect(await row("clients", id)).toMatchObject({ offer: false, cancelled_at: expect.any(String) });
    expect(await press(cancelClientAction, { client: id, cancel: "false" })).toMatchObject({ done: "Reopened." });
  });

  it("can't be changed by someone signed out", async () => {
    const kept = new Map(jar);
    jar.clear();
    for (const [action, values] of [
      [addClientAction, client],
      [saveClientAction, { ...client, client: id }],
      [pauseClientAction, { client: id, pause: "true" }],
      [cancelClientAction, { client: id, cancel: "true" }],
      [makeWorkspaceAction, { client: id, person: "A", email: "a@example.com" }],
      [signInLinkAction, { client: id }],
      [newPaymentLinkAction, { client: id }],
      [markPaidAction, { invoice: id }],
      [cancelLinkAction, { invoice: id }],
      [saveSettingsAction, {}]
    ] as [Action, Record<string, string>][])
      expect(await press(action, values), action.name).toBe("/login");
    for (const [name, value] of kept) jar.set(name, value);
  });

  it("only the owner changes prices and the UPI ID", async () => {
    const { link } = await call({ do: "sign-in link", email: "admin@example.com", name: "Admin", role: "admin" });
    const password = "an admin password";
    expect(await press(choosePasswordAction, { key: linkKey(link), password, repeat: password })).toBe("/");
    expect(await press(saveSettingsAction, { upi_id: "mine@bank" })).toMatchObject({
      error: expect.stringContaining("owner")
    });
    expect(await press(pauseClientAction, { client: id, pause: "false" })).toMatchObject({ done: "Resumed." });
  });
});

describe("a backup", () => {
  it("goes into an empty Console and never over one in use", async () => {
    const saved = await readDatabase(call, "console");
    expect(Object.keys(saved).sort()).toEqual(["accounts", "clients", "events", "invoices", "settings", "staff"]);
    expect(saved.clients).toHaveLength(1);
    await expect(putDatabaseBack(call, "console", saved)).rejects.toThrow("already a database");

    forgetDatabases();
    process.env.LOCAL_DATA = folders[1];
    await putDatabaseBack(call, "console", saved);
    expect(await readDatabase(call, "console")).toEqual(saved);
    expect(await press(signInAction, { email: "owner@example.com", password: "another password" })).toBe("/");
    await expect(readDatabase(call, "other")).rejects.toThrow("one database");
  });
});
