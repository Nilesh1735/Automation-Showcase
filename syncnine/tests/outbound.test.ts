import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  contact: { data: { opted_out: false, opted_in: true }, error: null } as { data: unknown; error: unknown },
  saved: [] as Record<string, unknown>[],
  send: vi.fn()
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceClient: () => ({
    rpc: async (name: string) => ({
      data: name === "ensure_conversation" ? [{ contact_id: "c1", conversation_id: "v1", created: false }] : null,
      error: null
    }),
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => (table === "contacts" ? state.contact : { data: null, error: null }),
        insert: async (row: Record<string, unknown>) => {
          state.saved.push(row);
          return { error: null };
        }
      };
      return query;
    }
  })
}));
vi.mock("@/lib/connections", () => ({ whatsappAccount: async () => ({ phoneNumberId: "1", token: "t" }) }));
vi.mock("@/lib/meta/whatsapp", () => ({ sendMessage: state.send, templateMessage: () => ({}) }));
vi.mock("@/lib/meta/social", () => ({}));
vi.mock("@/lib/storage", () => ({}));
vi.mock("@/lib/subscription", () => ({ sendingPaused: async () => false, pausedMessage: "paused" }));

import { sendWhatsAppTemplate } from "@/lib/outbound";

const template = { id: "t", name: "offer", language: "en", status: "APPROVED", components: [] };
const send = (retryLater: boolean) =>
  sendWhatsAppTemplate("919800000001", template, { body: [] }, { sender: "campaign", optInOnly: false, retryLater });
const refused = (error: object) => ({ ok: false, error: { message: "x", code: 0, subcode: 0, status: 503, ...error } });

beforeEach(() => {
  state.saved = [];
  state.contact = { data: { opted_out: false, opted_in: true }, error: null };
  state.send.mockReset();
});

describe("a template that couldn't be sent", () => {
  it("leaves no Not sent line in the chat when the campaign tries again later", async () => {
    state.send.mockResolvedValue(refused({}));
    expect(await send(true)).toMatchObject({ ok: false, trouble: "meta", maybeSent: false });
    expect(state.saved).toEqual([]);
    expect(await send(false)).toMatchObject({ ok: false, trouble: "meta" });
    expect(state.saved).toMatchObject([{ status: "failed" }]);
  });

  it("shows in the chat when it's about this person, or when it may have gone out", async () => {
    state.send.mockResolvedValueOnce(refused({ status: 400, code: 131026 }));
    expect(await send(true)).toMatchObject({ ok: false, trouble: undefined });
    state.send.mockResolvedValueOnce(refused({ status: 0, timedOut: true }));
    expect(await send(true)).toMatchObject({ ok: false, trouble: "meta", maybeSent: true });
    expect(state.saved).toHaveLength(2);
  });

  it("is never tried when nobody can tell whether they replied STOP", async () => {
    state.contact = { data: null, error: { message: "timed out" } };
    await expect(send(true)).rejects.toThrow(/opt-out/);
    expect(state.send).not.toHaveBeenCalled();
  });
});
