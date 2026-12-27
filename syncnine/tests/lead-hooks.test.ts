import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InboundEvent } from "@/lib/meta/events";

/** What each table answers, and what was written, for the stand-in database below. */
const state = vi.hoisted(() => ({
  tables: {} as Record<string, unknown>,
  writes: [] as { table: string; method: string; value: unknown }[],
  paused: false
}));

vi.mock("@/lib/supabase/server", () => {
  const query = (table: string) => {
    const answer = () => ({ data: state.tables[table] ?? null, error: null, count: 0 });
    const chain: unknown = new Proxy(() => undefined, {
      get: (_, name) => {
        if (name === "then") return (resolve: (value: unknown) => void) => resolve(answer());
        return (value: unknown) => {
          if (["insert", "update", "delete"].includes(String(name)))
            state.writes.push({ table, method: String(name), value });
          return chain;
        };
      }
    });
    return chain;
  };
  return { serviceClient: () => ({ from: query, rpc: async () => ({ data: null, error: null }) }) };
});
vi.mock("@/lib/lead-capture", () => ({
  captureLead: vi.fn(async (lead: { linkCode?: string }) =>
    lead.linkCode === "NOPE9" ? null : { id: "lead", created: true, assignee: null }
  )
}));
vi.mock("@/lib/connections", () => ({
  getConnection: async () => ({ details: { phoneNumberId: "PHONE", userId: "IG" }, secrets: {} }),
  facebookAccount: async () => ({ pageId: "PAGE" }),
  instagramAccount: async () => ({ userId: "IG" }),
  metaApp: async () => ({ appId: "" }),
  whatsappAccount: async () => null
}));
vi.mock("@/lib/outbound", () => ({
  ensureConversation: async () => ({ contactId: "contact", conversationId: "chat", created: false }),
  sendWhatsAppText: vi.fn(async () => ({ ok: true })),
  sendWhatsAppFlow: vi.fn(async () => ({ ok: true })),
  sendWhatsAppTemplate: vi.fn(async () => ({ ok: true })),
  sendDirectReply: vi.fn(async () => ({ ok: true })),
  sendPrivateReply: vi.fn(async () => ({ ok: true }))
}));
vi.mock("@/lib/meta/social", () => ({
  facebookProfile: async () => "",
  instagramProfile: async () => ({ name: "", username: "customer1", followsBusiness: false }),
  replyToFacebookComment: vi.fn(async () => ({ ok: true, data: { id: "reply" } })),
  replyToInstagramComment: vi.fn(async () => ({ ok: true, data: { id: "reply" } }))
}));
vi.mock("@/lib/subscription", () => ({ sendingPaused: async () => state.paused }));
vi.mock("@/lib/logs", () => ({ addLog: vi.fn(async () => undefined), addRuleLog: vi.fn(async () => undefined) }));

import { handleEvents } from "@/lib/inbound";
import { captureLead } from "@/lib/lead-capture";
import { addLog } from "@/lib/logs";
import { replyToInstagramComment } from "@/lib/meta/social";
import { sendDirectReply, sendWhatsAppText } from "@/lib/outbound";

const at = new Date("2026-12-27T10:00:00Z");
const message = (change: object = {}): InboundEvent => ({
  type: "wa_message",
  phoneNumberId: "PHONE",
  from: "919800000001",
  profileName: "Customer 1",
  id: "wamid.1",
  at,
  kind: "text",
  text: "What's the price?",
  media: null,
  flow: null,
  ad: null,
  ...change
});
const comment = (change: object = {}): InboundEvent => ({
  type: "comment",
  channel: "instagram",
  accountId: "IG",
  verb: "add",
  id: "c1",
  postId: "p1",
  parentId: null,
  text: "price please",
  fromId: "17840001",
  fromName: "customer1",
  at,
  ...change
});
const rule = (change: object = {}) => ({
  id: "rule",
  name: "Price question",
  keywords: ["price"],
  match: "contains",
  action: "text",
  reply: "Here you go",
  private_reply: "",
  template_id: null,
  flow_id: null,
  post_ids: [],
  followers_only: false,
  save_lead: true,
  position: 1,
  active: true,
  ...change
});

/** Runs the events and checks nothing went wrong quietly (handleEvents logs errors instead of throwing). */
async function receive(...events: InboundEvent[]) {
  await handleEvents(events);
  const problems = vi.mocked(addLog).mock.calls.filter(([, , options]) => options?.level === "error");
  expect(problems).toEqual([]);
  return vi.mocked(captureLead).mock.calls.map(([lead]) => lead);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.tables = { messages: { id: "m1" }, rules: [], rule_log: [], comments: [] };
  state.writes = [];
  state.paused = false;
});

describe("WhatsApp messages", () => {
  // The saved-messages lookup reads a list, the insert one row; the stand-in answers both with one row, so it is
  // only used where a delivery has no earlier copy.
  beforeEach(() => {
    const row = Object.assign([], { id: "m1" });
    state.tables.messages = row;
  });

  it("saves a lead and still replies when a keyword rule matches", async () => {
    state.tables.rules = [rule()];
    expect(await receive(message())).toEqual([
      { source: "keyword", contactId: "contact", detail: "Price question", need: "What's the price?" }
    ]);
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
  });

  it("saves nothing when the rule isn't set to, or no rule matches", async () => {
    state.tables.rules = [rule({ save_lead: false })];
    expect(await receive(message())).toEqual([]);
    state.tables.rules = [rule()];
    expect(await receive(message({ text: "hello" }))).toEqual([]);
  });

  it("still saves the lead while the subscription is paused, and sends nothing", async () => {
    state.paused = true;
    state.tables.rules = [rule()];
    expect(await receive(message())).toHaveLength(1);
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("saves the ad someone tapped, once, even when a rule matches too", async () => {
    state.tables.rules = [rule()];
    const ad = { id: "120", url: "https://fb.me/x", headline: "Winter offer", body: "", click: "abc" };
    expect(await receive(message({ ad }))).toEqual([
      {
        source: "ad",
        contactId: "contact",
        detail: "Winter offer",
        need: "What's the price?",
        ad: { id: "120", url: "https://fb.me/x", headline: "Winter offer", click: "abc" }
      }
    ]);
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
  });

  it("reads a lead link's code, and falls back to the rule when nobody made that code", async () => {
    state.tables.rules = [rule()];
    expect(await receive(message({ text: "price for two? (Ref K7P2M)" }))).toEqual([
      { source: "link", contactId: "contact", linkCode: "K7P2M", need: "price for two?" }
    ]);
    vi.mocked(captureLead).mockClear();
    const leads = await receive(message({ text: "price, ref NOPE9" }));
    expect(leads.map((lead) => lead.source)).toEqual(["link", "keyword"]);
  });

  it("saves completed lead and booking forms with their answers, and no other forms", async () => {
    const screen = {
      title: "Book",
      intro: "",
      button: "Send",
      fields: [{ label: "Service", type: "text", required: true, options: [] }]
    };
    const session = (category: string) => ({ id: "s1", flows: { name: "Booking form", category, screens: [screen] } });
    const answered = message({
      kind: "flow",
      text: "Form sent",
      flow: { token: "t".repeat(20), answers: { field_1: "Haircut" } }
    });
    state.tables.flow_sessions = session("APPOINTMENT_BOOKING");
    expect(await receive(answered)).toEqual([
      {
        source: "form",
        contactId: "contact",
        detail: "Booking form",
        need: "Service: Haircut",
        answers: { Service: "Haircut" }
      }
    ]);
    vi.mocked(captureLead).mockClear();
    state.tables.flow_sessions = session("SURVEY");
    expect(await receive(answered)).toEqual([]);
  });

  it("doesn't make a lead of someone who says STOP", async () => {
    state.tables.rules = [rule({ keywords: [] })];
    expect(await receive(message({ text: "STOP" }))).toEqual([]);
  });
});

describe("Instagram and Facebook", () => {
  const dm: InboundEvent = {
    type: "dm",
    channel: "instagram",
    accountId: "IG",
    senderId: "17840001",
    recipientId: "IG",
    id: "mid.1",
    text: "price?",
    attachments: [],
    echo: false,
    appId: "",
    at
  };
  beforeEach(() => {
    state.tables.messages = Object.assign([], { id: "m1" });
    state.tables.contacts = { name: "", username: "customer1" };
  });

  it("saves a lead from a direct message, but not when the rule is for followers and they aren't one", async () => {
    state.tables.rules = [rule()];
    expect(await receive(dm)).toEqual([
      { source: "keyword", contactId: "contact", detail: "Price question", need: "price?" }
    ]);
    expect(sendDirectReply).toHaveBeenCalledTimes(1);
    vi.clearAllMocks();
    state.tables.rules = [rule({ followers_only: true })];
    expect(await receive(dm)).toEqual([]);
    expect(sendDirectReply).not.toHaveBeenCalled();
  });

  it("saves a lead from a comment, with the person's @name", async () => {
    state.tables.rules = [rule({ action: "reply" })];
    expect(await receive(comment())).toEqual([
      {
        source: "keyword",
        channel: "instagram",
        externalId: "17840001",
        username: "customer1",
        detail: "Price question",
        need: "price please"
      }
    ]);
    expect(replyToInstagramComment).toHaveBeenCalledTimes(1);
  });

  it("never makes a lead of the business's own comments", async () => {
    state.tables.rules = [rule({ action: "reply" })];
    expect(await receive(comment({ fromId: "IG" }))).toEqual([]);
  });

  it("saves a comment's lead while paused, and replies to nobody", async () => {
    state.paused = true;
    state.tables.rules = [rule({ action: "reply" })];
    expect(await receive(comment())).toHaveLength(1);
    expect(replyToInstagramComment).not.toHaveBeenCalled();
  });
});
