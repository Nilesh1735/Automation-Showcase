import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "@/lib/db/engine";

const mocks = vi.hoisted(() => ({
  database: null as ReturnType<typeof import("./support/workspace").testWorkspace> | null,
  send: vi.fn()
}));
vi.mock("@/lib/db/server", () => ({ serviceClient: () => mocks.database?.server }));
vi.mock("@/lib/outbound", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("@/lib/connect", () => ({ renewInstagramToken: vi.fn() }));
vi.mock("@/lib/publishing", () => ({ publishPost: vi.fn(), publishColumns: "" }));
vi.mock("@/lib/storage", () => ({ signedMediaUrl: vi.fn() }));
vi.mock("@/lib/subscription", () => ({
  checkLicence: vi.fn(),
  sendingPaused: vi.fn(async () => false),
  pausedMessage: "Sending is paused until the SyncNine subscription is renewed."
}));
vi.mock("@/lib/staff", () => ({ staffWithRole: vi.fn(async () => ({ userId: "u1", role: "admin" })) }));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { resendFailedAction, resumeCampaignAction } from "@/app/actions/campaigns";
import { maxTries, nextHold } from "@/lib/campaign-hold";
import { type GraphError, sendTrouble } from "@/lib/meta/graph";
import { runCampaigns } from "@/lib/scheduler";
import { testWorkspace } from "./support/workspace";

const campaignId = "11111111-1111-4111-8111-111111111111";
const start = new Date("2026-12-27T10:00:00.000Z");
const later = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const outage = { ok: false, error: "Couldn't reach Meta.", trouble: "meta" };

const templateId = "22222222-2222-4222-8222-222222222222";
let database: ReturnType<typeof testWorkspace>;
const campaign = () => database.row("campaigns", campaignId);
const people = () => database.engine.find("campaign_recipients", "1", [], "order by id");
const statuses = () => people().map((row) => row.status);
const logs = () => database.engine.find("logs", "1", [], "order by id").map((row) => row.body as string);
const setCampaign = (values: Row) => database.engine.update("campaigns", values, "id = ?", [campaignId]);
const setPerson = (index: number, values: Row) =>
  database.engine.update("campaign_recipients", values, "id = ?", [people()[index]?.id]);
const form = () => {
  const data = new FormData();
  data.set("campaign", campaignId);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  database = testWorkspace();
  mocks.database = database;
  mocks.send.mockImplementation(async (phone: string) => ({ ok: true, id: `wamid.${phone}` }));
  database.engine.insert("templates", {
    id: templateId,
    name: "offer",
    language: "en",
    category: "MARKETING",
    status: "APPROVED"
  });
  database.engine.insert("campaigns", {
    id: campaignId,
    name: "Festive offer",
    template_id: templateId,
    status: "sending",
    send_at: start
  });
  for (const last of [1, 2, 3])
    database.engine.insert("campaign_recipients", { campaign_id: campaignId, phone: `91980000000${last}` });
});

describe("campaigns", () => {
  it("sends to everyone and then finishes", async () => {
    expect(await runCampaigns(start)).toBe(3);
    expect(statuses()).toEqual(["sent", "sent", "sent"]);
    await runCampaigns(later(1));
    expect(campaign().status).toBe("done");
  });

  it("holds when Meta can't be reached, keeps everyone waiting and carries on by itself", async () => {
    mocks.send.mockResolvedValue(outage);
    expect(await runCampaigns(start)).toBe(1);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(statuses()).toEqual(["pending", "pending", "pending"]);
    expect(campaign()).toMatchObject({ status: "sending", holds: 1, hold_until: later(1).toISOString() });
    expect(logs()).toHaveLength(1);

    // Still inside the wait: nothing is tried.
    expect(await runCampaigns(new Date(later(1).getTime() - 1))).toBe(0);

    // The next try goes to someone else, waits longer and isn't logged again.
    await runCampaigns(later(1));
    expect(mocks.send.mock.calls.map(([phone]) => phone)).toEqual(["919800000001", "919800000002"]);
    expect(campaign()).toMatchObject({ holds: 2, hold_until: later(6).toISOString() });
    expect(logs()).toHaveLength(1);

    mocks.send.mockImplementation(async (phone: string) => ({ ok: true, id: `wamid.${phone}` }));
    expect(await runCampaigns(later(6))).toBe(3);
    expect(statuses()).toEqual(["sent", "sent", "sent"]);
    expect(campaign()).toMatchObject({ holds: 0, hold_until: null, hold_reason: "", held_since: null });
  });

  it("keeps going when only one person's message fails", async () => {
    mocks.send.mockResolvedValueOnce({ ok: false, error: "This number can't receive the message." });
    await runCampaigns(start);
    expect(statuses()).toEqual(["failed", "sent", "sent"]);
    expect(campaign().holds).toBe(0);
  });

  it("doesn't send twice to someone whose message may have gone out", async () => {
    mocks.send.mockResolvedValueOnce({ ...outage, maybeSent: true });
    await runCampaigns(start);
    expect(statuses()).toEqual(["failed", "pending", "pending"]);
    expect(people()[0]?.error).toMatch(/may have arrived/);
    expect(campaign().holds).toBe(1);
  });

  it("gives up on one number that never gets through, not on the campaign", async () => {
    database.engine.remove("campaign_recipients", "id <> ?", [people()[0]?.id]);
    setPerson(0, { tries: maxTries - 1 });
    mocks.send.mockResolvedValue(outage);
    await runCampaigns(start);
    expect(statuses()).toEqual(["failed"]);
  });

  it("puts the person back when the chat couldn't be opened", async () => {
    mocks.send.mockRejectedValueOnce(new Error("Couldn't open the chat"));
    await runCampaigns(start);
    expect(statuses()).toEqual(["pending", "pending", "pending"]);
    expect(campaign().holds).toBe(1);
  });

  it("never finishes a campaign because the database didn't answer", async () => {
    database.down.add("campaign_recipients");
    await runCampaigns(start);
    expect(campaign().status).toBe("sending");
    database.down.clear();
    database.down.add("settings");
    expect(await runCampaigns(start)).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("pauses after a day, and Try again starts it", async () => {
    setCampaign({ holds: 20, held_since: later(-24 * 60) });
    mocks.send.mockResolvedValue(outage);
    await runCampaigns(start);
    expect(campaign()).toMatchObject({ status: "paused", hold_until: null, hold_reason: "Couldn't reach Meta." });
    expect(await resumeCampaignAction({ error: "" }, form())).toMatchObject({ done: "Trying again within a minute." });
    expect(campaign()).toMatchObject({ status: "sending", holds: 0, held_since: null });
  });

  it("sends a finished campaign again only to the people it failed for", async () => {
    setCampaign({ status: "done" });
    setPerson(0, { status: "failed", error: "Couldn't reach Meta." });
    setPerson(1, { status: "delivered", meta_id: "wamid.2" });
    setPerson(2, { status: "skipped", error: "This customer replied STOP." });
    expect(await resendFailedAction({ error: "" }, form())).toMatchObject({
      done: "Sending again to 1 person. It starts within a minute."
    });
    await runCampaigns(start);
    expect(mocks.send.mock.calls.map(([phone]) => phone)).toEqual(["919800000001"]);
    expect(statuses()).toEqual(["sent", "delivered", "skipped"]);
    expect(await resendFailedAction({ error: "" }, form())).toMatchObject({
      error: "Wait until the campaign has finished."
    });
  });
});

describe("what a failed message says about the next one", () => {
  const error = (change: Partial<GraphError>): GraphError => ({
    message: "x",
    code: 0,
    subcode: 0,
    status: 400,
    ...change
  });
  it("reads Meta's codes", () => {
    expect(sendTrouble(error({ status: 0 }))).toBe("meta");
    expect(sendTrouble(error({ status: 503 }))).toBe("meta");
    expect(sendTrouble(error({ code: 131016 }))).toBe("meta");
    expect(sendTrouble(error({ code: 130429 }))).toBe("limit");
    expect(sendTrouble(error({ status: 429 }))).toBe("limit");
    expect(sendTrouble(error({ code: 190, status: 401 }))).toBe("account");
    expect(sendTrouble(error({ code: 131042 }))).toBe("account");
    expect(sendTrouble(error({ code: 132015 }))).toBe("template");
    // About one person: not on WhatsApp, too many to the same number, opted out of marketing, a wrong value.
    for (const code of [131026, 131056, 131050, 132000]) expect(sendTrouble(error({ code }))).toBeNull();
  });
  it("waits longer each time, and longer at first when someone has to fix it", () => {
    const minutes = (holds: number, trouble: "meta" | "account") =>
      (Date.parse(nextHold({ holds, held_since: start.toISOString() }, trouble, "x", start).hold_until ?? "") -
        start.getTime()) /
      60_000;
    expect([0, 1, 2, 3, 4, 9].map((holds) => minutes(holds, "meta"))).toEqual([1, 5, 15, 30, 60, 60]);
    expect([0, 1, 5].map((holds) => minutes(holds, "account"))).toEqual([30, 60, 60]);
  });
});
