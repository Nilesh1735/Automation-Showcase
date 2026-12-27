/**
 * Turns Meta's webhook payloads (WhatsApp, Messenger and Instagram) into a flat list of events. Pure and defensive:
 * anything it doesn't recognise is dropped, every string is capped. Unit tested with Meta's documented payloads.
 */

export type WhatsAppMessageKind =
  | "text"
  | "image"
  | "video"
  | "audio"
  | "document"
  | "sticker"
  | "location"
  | "button"
  | "interactive"
  | "flow"
  | "unsupported";

export type InboundEvent =
  | {
      type: "wa_message";
      phoneNumberId: string;
      from: string;
      profileName: string;
      id: string;
      at: Date;
      kind: WhatsAppMessageKind;
      text: string;
      media: { id: string; mime: string; filename: string } | null;
      flow: { token: string; answers: Record<string, unknown> } | null;
      /** The click-to-WhatsApp ad they tapped (first message only). */
      ad: { id: string; url: string; headline: string; body: string; click: string } | null;
    }
  | {
      type: "wa_status";
      phoneNumberId: string;
      id: string;
      status: "sent" | "delivered" | "read" | "failed";
      recipient: string;
      at: Date;
      error: string;
    }
  | { type: "wa_template"; templateId: string; name: string; language: string; status: string; reason: string }
  | {
      type: "dm";
      channel: "facebook" | "instagram";
      accountId: string;
      senderId: string;
      recipientId: string;
      id: string;
      text: string;
      attachments: { type: string; url: string }[];
      echo: boolean;
      /** For echoes: the app that sent the message, so SyncNine's own sends aren't saved twice. */
      appId: string;
      at: Date;
    }
  | {
      type: "comment";
      channel: "facebook" | "instagram";
      accountId: string;
      verb: "add" | "edited" | "remove" | "hide" | "unhide";
      id: string;
      postId: string;
      parentId: string | null;
      text: string;
      fromId: string;
      fromName: string;
      at: Date;
    };

type Json = Record<string, unknown>;

const str = (value: unknown, max = 4096) => (typeof value === "string" ? value.slice(0, max) : "");
const obj = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Meta sends seconds (WhatsApp, as a string) or milliseconds (Messenger). Anything odd becomes "now". */
function time(value: unknown, now: Date) {
  const number = typeof value === "string" ? Number(value) : typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(number) || number <= 0) return now;
  const date = new Date(number < 1e12 ? number * 1000 : number);
  return Number.isNaN(date.getTime()) ? now : date;
}

/** The ad in a message's referral. Posts with a WhatsApp button send one too; those aren't ads. */
function tappedAd(value: unknown) {
  const referral = obj(value);
  if (referral.source_type !== "ad") return null;
  const url = str(referral.source_url, 500);
  return {
    id: str(referral.source_id, 64),
    url: /^https:\/\//.test(url) ? url : "",
    headline: str(referral.headline, 200),
    body: str(referral.body, 500),
    click: str(referral.ctwa_clid, 500)
  };
}

function whatsappMessage(
  message: Json,
  phoneNumberId: string,
  names: Map<string, string>,
  now: Date
): InboundEvent | null {
  const from = str(message.from, 32);
  const id = str(message.id, 200);
  if (!from || !id) return null;
  const type = str(message.type, 32);
  const base = {
    type: "wa_message" as const,
    phoneNumberId,
    from,
    profileName: names.get(from) ?? "",
    id,
    at: time(message.timestamp, now),
    media: null,
    flow: null,
    ad: tappedAd(message.referral)
  };
  if (type === "text") return { ...base, kind: "text", text: str(obj(message.text).body) };
  if (type === "image" || type === "video" || type === "audio" || type === "document" || type === "sticker") {
    const media = obj(message[type]);
    const mediaId = str(media.id, 100);
    return {
      ...base,
      kind: type,
      text: str(media.caption, 1024),
      media: mediaId ? { id: mediaId, mime: str(media.mime_type, 100), filename: str(media.filename, 200) } : null
    };
  }
  if (type === "location") {
    const place = obj(message.location);
    const label = [str(place.name, 200), str(place.address, 300)].filter(Boolean).join(", ");
    const where =
      typeof place.latitude === "number" && typeof place.longitude === "number"
        ? `${place.latitude}, ${place.longitude}`
        : "";
    return { ...base, kind: "location", text: [label, where].filter(Boolean).join(" ") || "Location" };
  }
  if (type === "button") return { ...base, kind: "button", text: str(obj(message.button).text, 200) };
  if (type === "interactive") {
    const interactive = obj(message.interactive);
    const kind = str(interactive.type, 32);
    if (kind === "nfm_reply") {
      const reply = obj(interactive.nfm_reply);
      let answers: Json = {};
      try {
        answers = obj(JSON.parse(str(reply.response_json, 20_000) || "{}"));
      } catch {
        answers = {};
      }
      const token = str(answers.flow_token, 80);
      const { flow_token: _token, ...rest } = answers;
      return { ...base, kind: "flow", text: str(reply.body, 200) || "Form sent", flow: { token, answers: rest } };
    }
    const chosen = obj(interactive.button_reply ?? interactive.list_reply);
    return { ...base, kind: "interactive", text: str(chosen.title, 200) };
  }
  return { ...base, kind: "unsupported", text: "" };
}

function whatsappChange(value: Json, now: Date): InboundEvent[] {
  const phoneNumberId = str(obj(value.metadata).phone_number_id, 64);
  const names = new Map<string, string>();
  for (const contact of arr(value.contacts)) {
    const entry = obj(contact);
    names.set(str(entry.wa_id, 32), str(obj(entry.profile).name, 120));
  }
  const events: InboundEvent[] = [];
  for (const message of arr(value.messages)) {
    const event = whatsappMessage(obj(message), phoneNumberId, names, now);
    if (event) events.push(event);
  }
  for (const item of arr(value.statuses)) {
    const status = obj(item);
    const state = str(status.status, 16);
    if (state !== "sent" && state !== "delivered" && state !== "read" && state !== "failed") continue;
    const firstError = obj(arr(status.errors)[0]);
    const error = [str(firstError.title, 200), str(obj(firstError.error_data).details, 300)].filter(Boolean).join(": ");
    events.push({
      type: "wa_status",
      phoneNumberId,
      id: str(status.id, 200),
      status: state,
      recipient: str(status.recipient_id, 32),
      at: time(status.timestamp, now),
      error
    });
  }
  return events;
}

function messagingEvents(channel: "facebook" | "instagram", accountId: string, items: unknown[], now: Date) {
  const events: InboundEvent[] = [];
  for (const item of items) {
    const event = obj(item);
    const message = obj(event.message);
    const id = str(message.mid, 200);
    if (!id) continue;
    events.push({
      type: "dm",
      channel,
      accountId,
      senderId: str(obj(event.sender).id, 64),
      recipientId: str(obj(event.recipient).id, 64),
      id,
      text: str(message.text, 2000),
      attachments: arr(message.attachments)
        .map((attachment) => {
          const entry = obj(attachment);
          return { type: str(entry.type, 32), url: str(obj(entry.payload).url, 2000) };
        })
        .filter((attachment) => attachment.type),
      echo: message.is_echo === true,
      appId:
        typeof message.app_id === "number" || typeof message.app_id === "string"
          ? String(message.app_id).slice(0, 32)
          : "",
      at: time(event.timestamp, now)
    });
  }
  return events;
}

function facebookFeed(accountId: string, value: Json, now: Date): InboundEvent | null {
  if (str(value.item, 32) !== "comment") return null;
  const verb = str(value.verb, 16);
  if (verb !== "add" && verb !== "edited" && verb !== "remove" && verb !== "hide" && verb !== "unhide") return null;
  const id = str(value.comment_id, 128);
  const postId = str(value.post_id, 128);
  if (!id || !postId) return null;
  const parent = str(value.parent_id, 128);
  const from = obj(value.from);
  return {
    type: "comment",
    channel: "facebook",
    accountId,
    verb,
    id,
    postId,
    parentId: parent && parent !== postId ? parent : null,
    text: str(value.message, 2200),
    fromId: str(from.id, 64),
    fromName: str(from.name, 120),
    at: time(value.created_time, now)
  };
}

function instagramComment(accountId: string, value: Json, now: Date): InboundEvent | null {
  // Facebook Login sends comment_id; Instagram Login sends id.
  const id = str(value.comment_id, 128) || str(value.id, 128);
  const postId = str(obj(value.media).id, 128);
  if (!id || !postId) return null;
  const from = obj(value.from);
  return {
    type: "comment",
    channel: "instagram",
    accountId,
    verb: "add",
    id,
    postId,
    parentId: str(value.parent_id, 128) || null,
    text: str(value.text, 2200),
    fromId: str(from.id, 64),
    fromName: str(from.username, 120),
    at: now
  };
}

export function parseWebhook(payload: unknown, now = new Date()): InboundEvent[] {
  const body = obj(payload);
  const object = str(body.object, 64);
  const events: InboundEvent[] = [];
  for (const rawEntry of arr(body.entry).slice(0, 1000)) {
    const entry = obj(rawEntry);
    const accountId = str(entry.id, 64);
    if (object === "whatsapp_business_account") {
      for (const rawChange of arr(entry.changes)) {
        const change = obj(rawChange);
        const value = obj(change.value);
        if (change.field === "messages") events.push(...whatsappChange(value, now));
        if (change.field === "message_template_status_update") {
          events.push({
            type: "wa_template",
            templateId: String(value.message_template_id ?? "").slice(0, 64),
            name: str(value.message_template_name, 512),
            language: str(value.message_template_language, 16),
            status: str(value.event, 32),
            reason: str(value.reason, 500)
          });
        }
      }
    } else if (object === "page" || object === "instagram") {
      const channel = object === "page" ? "facebook" : "instagram";
      events.push(...messagingEvents(channel, accountId, arr(entry.messaging), now));
      for (const rawChange of arr(entry.changes)) {
        const change = obj(rawChange);
        const value = obj(change.value);
        if (object === "page" && change.field === "feed") {
          const event = facebookFeed(accountId, value, now);
          if (event) events.push(event);
        }
        if (object === "instagram" && change.field === "comments") {
          const event = instagramComment(accountId, value, now);
          if (event) events.push(event);
        }
        // Instagram Login can deliver direct messages as a "messages" change too.
        if (object === "instagram" && change.field === "messages") {
          events.push(...messagingEvents("instagram", accountId, [value], now));
        }
      }
    }
  }
  return events;
}
