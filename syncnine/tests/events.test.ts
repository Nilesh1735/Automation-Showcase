import { describe, expect, it } from "vitest";
import { parseWebhook } from "@/lib/meta/events";

const now = new Date("2026-12-17T10:00:00Z");

const wa = (value: object) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "WABA",
      changes: [
        {
          field: "messages",
          value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PHONE" }, ...value }
        }
      ]
    }
  ]
});

describe("parseWebhook: WhatsApp", () => {
  it("reads a text message with the sender's profile name", () => {
    const events = parseWebhook(
      wa({
        contacts: [{ profile: { name: "Customer 1" }, wa_id: "919800000001" }],
        messages: [
          { from: "919800000001", id: "wamid.1", timestamp: "1797501600", type: "text", text: { body: "Price?" } }
        ]
      }),
      now
    );
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.type).toBe("wa_message");
    if (event?.type !== "wa_message") return;
    expect(event.from).toBe("919800000001");
    expect(event.profileName).toBe("Customer 1");
    expect(event.text).toBe("Price?");
    expect(event.kind).toBe("text");
    expect(event.phoneNumberId).toBe("PHONE");
  });

  it("reads the ad behind a first message, and ignores posts and odd values", () => {
    const from = (referral: unknown) => {
      const [event] = parseWebhook(
        wa({
          messages: [{ from: "919800000001", id: "wamid.9", type: "text", text: { body: "Hi" }, referral }]
        }),
        now
      );
      return event?.type === "wa_message" ? event.ad : undefined;
    };
    expect(
      from({
        source_url: "https://fb.me/x",
        source_id: "120",
        source_type: "ad",
        headline: "Winter offer",
        body: "Book now",
        media_type: "image",
        ctwa_clid: "abc"
      })
    ).toEqual({ id: "120", url: "https://fb.me/x", headline: "Winter offer", body: "Book now", click: "abc" });
    expect(from({ source_type: "post", source_id: "1" })).toBeNull();
    expect(from(undefined)).toBeNull();
    expect(from({ source_type: "ad", source_url: "javascript:alert(1)", headline: 5 })).toMatchObject({
      url: "",
      headline: ""
    });
  });

  it("reads an image with its media id", () => {
    const [event] = parseWebhook(
      wa({
        messages: [
          {
            from: "919800000001",
            id: "wamid.2",
            timestamp: "1797501600",
            type: "image",
            image: { id: "MEDIA", mime_type: "image/jpeg", caption: "Look" }
          }
        ]
      }),
      now
    );
    expect(event?.type === "wa_message" && event.media?.id).toBe("MEDIA");
  });

  it("reads delivery statuses and failures", () => {
    const events = parseWebhook(
      wa({
        statuses: [
          { id: "wamid.3", status: "delivered", timestamp: "1797501600", recipient_id: "919800000001" },
          {
            id: "wamid.4",
            status: "failed",
            timestamp: "1797501600",
            recipient_id: "919800000002",
            errors: [{ code: 131047, title: "Re-engagement message" }]
          }
        ]
      }),
      now
    );
    expect(events.map((event) => event.type)).toEqual(["wa_status", "wa_status"]);
    const failed = events[1];
    expect(failed?.type === "wa_status" && failed.status).toBe("failed");
    expect(failed?.type === "wa_status" && failed.error).toContain("Re-engagement");
  });

  it("reads a completed flow (nfm_reply)", () => {
    const [event] = parseWebhook(
      wa({
        messages: [
          {
            from: "919800000001",
            id: "wamid.5",
            timestamp: "1797501600",
            type: "interactive",
            interactive: {
              type: "nfm_reply",
              nfm_reply: { name: "flow", response_json: '{"flow_token":"sn_abc","field_1":"Lead 004"}' }
            }
          }
        ]
      }),
      now
    );
    expect(event?.type === "wa_message" && event.kind).toBe("flow");
    expect(event?.type === "wa_message" && event.flow?.token).toBe("sn_abc");
    expect(event?.type === "wa_message" && event.flow?.answers.field_1).toBe("Lead 004");
  });

  it("reads template status updates", () => {
    const [event] = parseWebhook({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA",
          changes: [
            {
              field: "message_template_status_update",
              value: {
                event: "REJECTED",
                message_template_id: 77,
                message_template_name: "offer",
                message_template_language: "en",
                reason: "INVALID_FORMAT"
              }
            }
          ]
        }
      ]
    });
    expect(event).toMatchObject({ type: "wa_template", name: "offer", language: "en", status: "REJECTED" });
  });

  it("drops anything it doesn't recognise", () => {
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook({ object: "unknown", entry: [{}] })).toEqual([]);
    expect(parseWebhook(wa({ messages: [{ type: "text" }] }))).toEqual([]);
  });
});

describe("parseWebhook: Messenger and Instagram", () => {
  it("reads a Messenger message and an echo", () => {
    const events = parseWebhook(
      {
        object: "page",
        entry: [
          {
            id: "PAGE",
            time: 1797501600000,
            messaging: [
              {
                sender: { id: "PSID" },
                recipient: { id: "PAGE" },
                timestamp: 1797501600000,
                message: { mid: "m_1", text: "Hello" }
              },
              {
                sender: { id: "PAGE" },
                recipient: { id: "PSID" },
                timestamp: 1797501600000,
                message: { mid: "m_2", text: "Hi", is_echo: true, app_id: 123 }
              }
            ]
          }
        ]
      },
      now
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: "dm", channel: "facebook", senderId: "PSID", text: "Hello", echo: false });
    expect(events[1]).toMatchObject({ type: "dm", echo: true, appId: "123" });
  });

  it("reads an Instagram direct message", () => {
    const [event] = parseWebhook(
      {
        object: "instagram",
        entry: [
          {
            id: "IGID",
            time: 1797501600,
            messaging: [
              {
                sender: { id: "IGSID" },
                recipient: { id: "IGID" },
                timestamp: 1797501600000,
                message: { mid: "ig_1", text: "Hi" }
              }
            ]
          }
        ]
      },
      now
    );
    expect(event).toMatchObject({ type: "dm", channel: "instagram", accountId: "IGID", senderId: "IGSID" });
  });

  it("reads Instagram comments from either login (comment_id or id)", () => {
    const viaPage = parseWebhook({
      object: "instagram",
      entry: [
        {
          id: "IGID",
          changes: [
            {
              field: "comments",
              value: { comment_id: "C1", text: "Price?", from: { id: "U1", username: "lead004" }, media: { id: "M1" } }
            }
          ]
        }
      ]
    });
    const viaInstagram = parseWebhook({
      object: "instagram",
      entry: [
        {
          id: "IGID",
          changes: [
            {
              field: "comments",
              value: { id: "C2", text: "Price?", from: { id: "U1", username: "lead004" }, media: { id: "M1" } }
            }
          ]
        }
      ]
    });
    expect(viaPage[0]).toMatchObject({
      type: "comment",
      channel: "instagram",
      id: "C1",
      postId: "M1",
      fromName: "lead004"
    });
    expect(viaInstagram[0]).toMatchObject({ type: "comment", id: "C2" });
  });

  it("reads a Facebook Page comment from the feed", () => {
    const [event] = parseWebhook({
      object: "page",
      entry: [
        {
          id: "PAGE",
          changes: [
            {
              field: "feed",
              value: {
                item: "comment",
                verb: "add",
                comment_id: "P_C1",
                post_id: "PAGE_POST",
                parent_id: "PAGE_POST",
                message: "Nice",
                from: { id: "U2", name: "Customer 1" },
                created_time: 1797501600
              }
            }
          ]
        }
      ]
    });
    expect(event).toMatchObject({
      type: "comment",
      channel: "facebook",
      verb: "add",
      id: "P_C1",
      postId: "PAGE_POST",
      text: "Nice"
    });
  });
});
