import "server-only";
import { facebookAccount, instagramAccount, whatsappAccount } from "@/lib/connections";
import { randomToken } from "@/lib/crypto";
import { type Channel, replyWindow } from "@/lib/domain";
import { flowFirstScreen } from "@/lib/flows";
import { explainGraphError, type SendTrouble, sendTrouble } from "@/lib/meta/graph";
import { type Recipient, type ReplyMode, sendFacebookMessage, sendInstagramMessage } from "@/lib/meta/social";
import {
  flowMessage,
  mediaMessage,
  sendMessage,
  type TemplateParameters,
  templateMessage,
  textMessage,
  uploadMedia
} from "@/lib/meta/whatsapp";
import { logProblem } from "@/lib/problem";
import { heldLimitText, readMedia } from "@/lib/storage";
import { serviceClient } from "@/lib/supabase/server";
import { fillTemplateText, type TemplateComponent, templateShape } from "@/lib/templates";

export type SendResult =
  | { ok: true; id: string }
  | {
      ok: false;
      error: string;
      /** Set when the next message would fail the same way (Meta down, a limit, the account, the template). */
      trouble?: SendTrouble;
      /** Meta didn't answer in time, so the message may have gone out. */
      maybeSent?: boolean;
    };
type Sender = "team" | "auto" | "campaign";
type SendOptions = {
  sender: Sender;
  note?: string;
  sentBy?: string | null;
  /** The caller tries again later, so a failure that isn't about this person leaves no "Not sent" in the chat. */
  retryLater?: boolean;
};

type ConversationRow = {
  id: string;
  channel: Channel;
  contact_id: string;
  last_customer_at: string | null;
  contacts: { external_id: string; name: string; username: string; opted_out: boolean; opted_in: boolean };
};

export async function loadConversation(conversationId: string) {
  const { data } = await serviceClient()
    .from("conversations")
    .select("id, channel, contact_id, last_customer_at, contacts(external_id, name, username, opted_out, opted_in)")
    .eq("id", conversationId)
    .maybeSingle();
  return (data as ConversationRow | null) ?? null;
}

/** The contact and chat for a person on a channel, made if they don't exist yet. */
export async function ensureConversation(channel: Channel, externalId: string, name = "", username = "") {
  const { data, error } = await serviceClient().rpc("ensure_conversation", {
    p_channel: channel,
    p_external_id: externalId,
    p_name: name,
    p_username: username
  });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) throw new Error(`Couldn't open the chat (${error?.message ?? "no row"}).`);
  return {
    contactId: row.contact_id as string,
    conversationId: row.conversation_id as string,
    created: Boolean(row.created)
  };
}

/** Saves a message SyncNine sent (or tried to) and moves its chat to the top. */
export async function recordOutgoing(
  conversationId: string,
  message: {
    sender: Sender;
    kind: string;
    body: string;
    note?: string;
    metaId?: string | null;
    failed?: string;
    sentBy?: string | null;
    media?: { path: string; mime: string; name?: string } | null;
  }
) {
  const db = serviceClient();
  const at = new Date().toISOString();
  const { error } = await db.from("messages").insert({
    conversation_id: conversationId,
    direction: "out",
    sender: message.sender,
    kind: message.kind,
    body: message.body.slice(0, 4096),
    note: (message.note ?? "").slice(0, 200),
    meta_id: message.metaId || null,
    status: message.failed ? "failed" : "sent",
    error: (message.failed ?? "").slice(0, 500),
    sent_by: message.sentBy ?? null,
    media: message.media ?? null,
    created_at: at
  });
  if (error) logProblem("a sent message couldn't be saved", { error: error.message });
  const preview = message.body || (message.media ? "File" : message.kind);
  await db.rpc("bump_conversation", {
    p_conversation: conversationId,
    p_from_customer: false,
    p_at: at,
    p_preview: message.failed ? `Not sent: ${preview}` : preview
  });
}

async function finish(
  conversationId: string,
  result: { ok: true; data: { id: string } } | { ok: false; error: Parameters<typeof explainGraphError>[0] },
  message: Parameters<typeof recordOutgoing>[1],
  retryLater = false
): Promise<SendResult> {
  if (result.ok) {
    await recordOutgoing(conversationId, { ...message, metaId: result.data.id || null });
    return { ok: true, id: result.data.id };
  }
  const reason = explainGraphError(result.error);
  const trouble = sendTrouble(result.error) ?? undefined;
  const maybeSent = Boolean(result.error.timedOut);
  if (!(retryLater && trouble && !maybeSent)) await recordOutgoing(conversationId, { ...message, failed: reason });
  return { ok: false, error: reason, trouble, maybeSent };
}

const optedOutError = "This customer replied STOP. They get no more messages until they reply START.";

/* WhatsApp --------------------------------------------------------------------------------------------------------- */

/** Free text in a WhatsApp chat. Only inside 24 hours of the customer's last message. */
export async function sendWhatsAppText(
  conversationId: string,
  text: string,
  options: SendOptions
): Promise<SendResult> {
  const chat = await loadConversation(conversationId);
  if (chat?.channel !== "whatsapp") return { ok: false, error: "That chat wasn't found." };
  if (chat.contacts.opted_out) return { ok: false, error: optedOutError };
  if (replyWindow("whatsapp", chat.last_customer_at, new Date()).state !== "open") {
    return { ok: false, error: "More than 24 hours since the customer's last message. Send an approved template." };
  }
  const account = await whatsappAccount();
  if (!account) return { ok: false, error: "WhatsApp isn't connected. Set it up in API setup." };
  const result = await sendMessage(account, textMessage(chat.contacts.external_id, text));
  return finish(conversationId, result, {
    sender: options.sender,
    kind: "text",
    body: text,
    note: options.note,
    sentBy: options.sentBy
  });
}

export type TemplateRow = {
  id: string;
  name: string;
  language: string;
  status: string;
  components: TemplateComponent[];
};

/**
 * An approved template to a number, in a chat or a campaign. Respects opt-outs and, when switched on, sends only to
 * people who opted in.
 */
export async function sendWhatsAppTemplate(
  phone: string,
  template: TemplateRow,
  parameters: TemplateParameters,
  options: SendOptions & { name?: string; optInOnly: boolean }
): Promise<SendResult & { conversationId?: string }> {
  if (template.status !== "APPROVED") {
    return { ok: false, error: `Template ${template.name} isn't approved yet.`, trouble: "template" };
  }
  const shape = templateShape(template.components);
  if (parameters.body.length < shape.bodyVariables || parameters.body.some((value) => !value.trim())) {
    return { ok: false, error: `Template ${template.name} needs ${shape.bodyVariables} values.` };
  }
  if (shape.needsMedia && !parameters.header)
    return { ok: false, error: `Template ${template.name} needs a header file.` };
  const { conversationId } = await ensureConversation("whatsapp", phone, options.name ?? "");
  const { data: contact, error: contactError } = await serviceClient()
    .from("contacts")
    .select("opted_out, opted_in")
    .eq("channel", "whatsapp")
    .eq("external_id", phone)
    .maybeSingle();
  // Without an answer nobody knows if they replied STOP, so nothing goes out.
  if (contactError) throw new Error(`Couldn't check the opt-out (${contactError.message}).`);
  if (contact?.opted_out) return { ok: false, error: optedOutError, conversationId };
  if (options.optInOnly && !contact?.opted_in) {
    return { ok: false, error: "Templates go only to people who opted in (see API setup).", conversationId };
  }
  const account = await whatsappAccount();
  if (!account) {
    return {
      ok: false,
      error: "WhatsApp isn't connected. Set it up in API setup.",
      trouble: "account",
      conversationId
    };
  }
  const result = await sendMessage(
    account,
    templateMessage(phone, template.name, template.language, {
      header: parameters.header,
      body: parameters.body.slice(0, shape.bodyVariables)
    })
  );
  const body = fillTemplateText(shape.body, parameters.body);
  const sent = await finish(
    conversationId,
    result,
    {
      sender: options.sender,
      kind: "template",
      body,
      note: options.note ?? `Template ${template.name}`,
      sentBy: options.sentBy
    },
    options.retryLater
  );
  return { ...sent, conversationId };
}

/** A photo, video, audio clip or document in a WhatsApp chat, already uploaded to storage so the chat can show it. */
export async function sendWhatsAppFile(
  conversationId: string,
  stored: { path: string; mime: string; name: string },
  caption: string,
  options: SendOptions
): Promise<SendResult> {
  const chat = await loadConversation(conversationId);
  if (chat?.channel !== "whatsapp") return { ok: false, error: "That chat wasn't found." };
  if (chat.contacts.opted_out) return { ok: false, error: optedOutError };
  if (replyWindow("whatsapp", chat.last_customer_at, new Date()).state !== "open") {
    return { ok: false, error: "More than 24 hours since the customer's last message. Send an approved template." };
  }
  const account = await whatsappAccount();
  if (!account) return { ok: false, error: "WhatsApp isn't connected. Set it up in API setup." };
  const blob = await readMedia(stored.path);
  if (blob === "too-large")
    return { ok: false, error: `WhatsApp files sent from SyncNine can be up to ${heldLimitText}.` };
  if (!blob) return { ok: false, error: "The file didn't finish uploading. Please choose it again." };
  const mime = stored.mime.split(";")[0] ?? "";
  const type = mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/")
        ? "audio"
        : "document";
  const uploaded = await uploadMedia(account, new Blob([blob], { type: mime }), stored.name || "file");
  if (!uploaded.ok) return { ok: false, error: explainGraphError(uploaded.error) };
  const result = await sendMessage(
    account,
    mediaMessage(chat.contacts.external_id, type, uploaded.data.id, caption, stored.name)
  );
  return finish(conversationId, result, {
    sender: options.sender,
    kind: type,
    body: caption,
    sentBy: options.sentBy,
    media: { path: stored.path, mime, name: stored.name.slice(0, 120) }
  });
}

export type FlowRow = { id: string; meta_id: string | null; name: string; status: string; screens: unknown };

/** A published flow in a WhatsApp chat (inside the 24-hour window). Its answers come back as a flow session. */
export async function sendWhatsAppFlow(
  phone: string,
  flow: FlowRow,
  options: SendOptions & { name?: string; body?: string; cta?: string }
): Promise<SendResult & { conversationId?: string }> {
  if (flow.status !== "PUBLISHED" || !flow.meta_id) return { ok: false, error: `Flow ${flow.name} isn't published.` };
  const { conversationId, contactId } = await ensureConversation("whatsapp", phone, options.name ?? "");
  const chat = await loadConversation(conversationId);
  if (chat?.contacts.opted_out) return { ok: false, error: optedOutError, conversationId };
  if (replyWindow("whatsapp", chat?.last_customer_at ?? null, new Date()).state !== "open") {
    return {
      ok: false,
      error: "Forms can be sent only within 24 hours of the customer's last message.",
      conversationId
    };
  }
  const account = await whatsappAccount();
  if (!account) return { ok: false, error: "WhatsApp isn't connected. Set it up in API setup.", conversationId };
  const token = `sn_${randomToken(18)}`;
  const body = options.body?.trim() || `Please fill in: ${flow.name}`;
  const result = await sendMessage(
    account,
    flowMessage(phone, {
      metaId: flow.meta_id,
      token,
      body: body.slice(0, 1024),
      cta: (options.cta?.trim() || "Open form").slice(0, 30),
      firstScreen: flowFirstScreen
    })
  );
  if (result.ok) {
    await serviceClient().from("flow_sessions").insert({ flow_id: flow.id, contact_id: contactId, token });
  }
  const sent = await finish(conversationId, result, {
    sender: options.sender,
    kind: "flow",
    body,
    note: options.note ?? `Flow ${flow.name}`,
    sentBy: options.sentBy
  });
  return { ...sent, conversationId };
}

/* Instagram and Messenger ----------------------------------------------------------------------------------------- */

/**
 * A reply in an Instagram or Messenger chat: a normal response inside 24 hours, a human agent reply from 24 hours to
 * 7 days, nothing after.
 */
export async function sendDirectReply(conversationId: string, text: string, options: SendOptions): Promise<SendResult> {
  const chat = await loadConversation(conversationId);
  if (!chat || chat.channel === "whatsapp") return { ok: false, error: "That chat wasn't found." };
  const window = replyWindow(chat.channel, chat.last_customer_at, new Date());
  if (window.state === "closed") {
    return { ok: false, error: "More than 7 days since the customer's last message, so Meta won't deliver a reply." };
  }
  const mode: ReplyMode =
    window.state === "human-agent"
      ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" }
      : { messaging_type: "RESPONSE" };
  return sendSocialMessage(chat.channel, { id: chat.contacts.external_id }, text, mode, conversationId, {
    ...options,
    note: options.note ?? (window.state === "human-agent" ? "Human agent reply" : undefined)
  });
}

/** A private reply to a comment: one message to the commenter, within 7 days of the comment. */
export async function sendPrivateReply(
  channel: "facebook" | "instagram",
  commentId: string,
  author: { id: string; name: string },
  text: string,
  options: SendOptions
): Promise<SendResult> {
  const { conversationId } = await ensureConversation(
    channel,
    author.id,
    author.name,
    channel === "instagram" ? author.name : ""
  );
  return sendSocialMessage(channel, { comment_id: commentId }, text, { messaging_type: "RESPONSE" }, conversationId, {
    ...options,
    note: options.note ?? "Private reply to a comment"
  });
}

async function sendSocialMessage(
  channel: "facebook" | "instagram",
  recipient: Recipient,
  text: string,
  mode: ReplyMode,
  conversationId: string,
  options: SendOptions
): Promise<SendResult> {
  if (channel === "facebook") {
    const account = await facebookAccount();
    if (!account) return { ok: false, error: "Facebook isn't connected. Connect it in Connect and settings." };
    return finish(conversationId, await sendFacebookMessage(account, recipient, text, mode), {
      sender: options.sender,
      kind: "text",
      body: text,
      note: options.note,
      sentBy: options.sentBy
    });
  }
  const account = await instagramAccount();
  if (!account) return { ok: false, error: "Instagram isn't connected. Connect it in Connect and settings." };
  return finish(conversationId, await sendInstagramMessage(account, recipient, text, mode), {
    sender: options.sender,
    kind: "text",
    body: text,
    note: options.note,
    sentBy: options.sentBy
  });
}
