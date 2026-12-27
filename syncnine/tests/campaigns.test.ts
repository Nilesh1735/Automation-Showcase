import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "./support/tables";

const mocks = vi.hoisted(() => ({
  database: null as ReturnType<typeof import("./support/tables").memoryDatabase> | null,
  send: vi.fn()
}));
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => mocks.database?.client }));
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
import { memoryDatabase } from "./support/tables";

const campaignId = "11111111-1111-4111-8111-111111111111";
const start = new Date("2026-12-27T10:00:00.000Z");
const later = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const outage = { ok: false, error: "Couldn't reach Meta.", trouble: "meta" };

let database: ReturnType<typeof memoryDatabase>;
const campaign = () => database.state.tables.campaigns?.[0] as Row;
const people = () => database.state.tables.campaign_recipients as Row[];
const statuses = () => people().map((row) => row.status);
const logs = () => (database.state.tables.logs ?? []).map((row) => row.body as string);
const form = () => {
  const data = new FormData();
  data.set("campaign", campaignId);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  database = memoryDatabase();
  mocks.database = database;
  mocks.send.mockImplementation(async (phone: string) => ({ ok: true, id: `wamid.${phone}` }));
  database.state.tables.settings = [{ id: true, opt_in_only: false }];
  database.state.tables.campaigns = [
    {
      id: campaignId,
      name: "Festive offer",
      status: "sending",
      variables: {},
      header_media_path: "",
      send_at: start.toISOString(),
      hold_until: null,
      hold_reason: "",
      holds: 0,
      held_since: null,
      templates: { id: "t1", name: "offer", language: "en", status: "APPROVED", components: [] }
    }
  ];
  database.state.tables.campaign_recipients = [1, 2, 3].map((id) => ({
    id,
    campaign_id: campaignId,
    phone: `91980000000${id}`,
    name: "",
    values: {},
    status: "pending",
    error: "",
    meta_id: null,
    sent_at: null,
    tries: 0
  }));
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
    database.state.tables.campaign_recipients = people().slice(0, 1);
    Object.assign(people()[0] as Row, { tries: maxTries - 1 });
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
    database.state.down.add("campaign_recipients");
    await runCampaigns(start);
    expect(campaign().status).toBe("sending");
    database.state.down.clear();
    database.state.down.add("settings");
    expect(await runCampaigns(start)).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("pauses after a day, and Try again starts it", async () => {
    Object.assign(campaign(), { holds: 20, held_since: later(-24 * 60).toISOString() });
    mocks.send.mockResolvedValue(outage);
    await runCampaigns(start);
    expect(campaign()).toMatchObject({ status: "paused", hold_until: null, hold_reason: "Couldn't reach Meta." });
    expect(await resumeCampaignAction({ error: "" }, form())).toMatchObject({ done: "Trying again within a minute." });
    expect(campaign()).toMatchObject({ status: "sending", holds: 0, held_since: null });
  });

  it("sends a finished campaign again only to the people it failed for", async () => {
    Object.assign(campaign(), { status: "done" });
    const [one, two, three] = people();
    Object.assign(one as Row, { status: "failed", error: "Couldn't reach Meta." });
    Object.assign(two as Row, { status: "delivered", meta_id: "wamid.2" });
    Object.assign(three as Row, { status: "skipped", error: "This customer replied STOP." });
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
