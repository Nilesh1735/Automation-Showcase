import "server-only";
import { CallBudgetSpent, callsLeft } from "@/lib/call-budget";
import { facebookAccount, getConnection, instagramAccount, metaApp, whatsappAccount } from "@/lib/connections";
import {
  autoReplyLimits,
  autoReplyRoom,
  type Channel,
  fillReply,
  findRule,
  type MatchMode,
  type OpeningDay,
  optKeyword,
  receiptCalls,
  shouldSendAway,
  statusOrder
} from "@/lib/domain";
import { isFlowScreen, labelAnswers } from "@/lib/flows";
import { captureLead } from "@/lib/lead-capture";
import { answerSummary, isLeadForm, linkCodeIn, withoutLinkCode } from "@/lib/leads";
import { addLog, addRuleLog } from "@/lib/logs";
import type { InboundEvent } from "@/lib/meta/events";
import { explainGraphError } from "@/lib/meta/graph";
import { facebookProfile, instagramProfile, replyToFacebookComment, replyToInstagramComment } from "@/lib/meta/social";
import { downloadMedia } from "@/lib/meta/whatsapp";
import {
  ensureConversation,
  type FlowRow,
  type SendResult,
  sendDirectReply,
  sendPrivateReply,
  sendWhatsAppFlow,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  type TemplateRow
} from "@/lib/outbound";
import { heldLimitText, isKeptType, maxHeldBytes, storeMedia } from "@/lib/storage";
import { sendingPaused } from "@/lib/subscription";
import { serviceClient } from "@/lib/supabase/server";
import { templateShape } from "@/lib/templates";

type Event<T extends InboundEvent["type"]> = Extract<InboundEvent, { type: T }>;

type RuleRow = {
  id: string;
  name: string;
  keywords: string[];
  match: MatchMode;
  action: "text" | "template" | "flow" | "reply";
  reply: string;
  private_reply: string;
  template_id: string | null;
  flow_id: string | null;
  post_ids: string[];
  followers_only: boolean;
  save_lead: boolean;
  position: number;
  active: boolean;
};

/** Outside calls one event may need, at most: a WhatsApp message with a file, a lead, a rule and a template reply. */
const callsPerMessage = 32;
const callsPerOther = 8;

/**
 * Handles one webhook delivery's events in order. One bad event is logged and doesn't stop the rest. Messages and
 * comments already saved (Meta sends deliveries again) are skipped with one lookup, and delivery receipts are applied
 * in groups, so a delivery costs few calls. When the run is close to Cloudflare's call limit, it throws
 * CallBudgetSpent: Meta gets an error, sends the delivery again later, and the next run carries on where this stopped.
 */
export async function handleEvents(events: InboundEvent[]) {
  const seen = await alreadySaved(events);
  const receipts: Event<"wa_status">[] = [];
  for (const event of events) {
    if (event.type === "wa_status") {
      receipts.push(event);
      continue;
    }
    if ((event.type === "wa_message" || event.type === "dm") && seen.messages.has(event.id)) continue;
    if (event.type === "comment" && event.verb === "add" && seen.comments.has(event.id)) continue;
    const needed =
      event.type === "wa_message" || event.type === "dm" || event.type === "comment" ? callsPerMessage : callsPerOther;
    if (callsLeft() < needed) throw new CallBudgetSpent();
    try {
      if (event.type === "wa_message") await onWhatsAppMessage(event);
      else if (event.type === "wa_template") await onTemplateStatus(event);
      else if (event.type === "dm") await onDirectMessage(event);
      else if (event.type === "comment") await onComment(event);
    } catch (error) {
      await addLog(
        "webhook",
        `An update from Meta couldn't be handled: ${error instanceof Error ? error.message : "unknown error"}.`,
        {
          level: "error"
        }
      );
    }
  }
  if (receipts.length > 0) {
    if (callsLeft() < receiptCalls(receipts)) throw new CallBudgetSpent();
    await onWhatsAppStatuses(receipts);
  }
}

/** Which of a delivery's messages and comments are saved already, in one lookup each. */
async function alreadySaved(events: InboundEvent[]) {
  const messageIds = events
    .filter((event) => event.type === "wa_message" || event.type === "dm")
    .map((event) => (event as { id: string }).id)
    .filter(Boolean);
  const commentIds = events
    .filter((event) => event.type === "comment" && event.verb === "add")
    .map((event) => (event as { id: string }).id)
    .filter(Boolean);
  const db = serviceClient();
  const [messages, comments] = await Promise.all([
    messageIds.length > 0
      ? db.from("messages").select("meta_id").in("meta_id", messageIds.slice(0, 500))
      : Promise.resolve({ data: [] }),
    commentIds.length > 0
      ? db.from("comments").select("meta_id").in("meta_id", commentIds.slice(0, 500))
      : Promise.resolve({ data: [] })
  ]);
  const ids = (rows: { meta_id: string | null }[] | null) => new Set((rows ?? []).map((row) => row.meta_id ?? ""));
  return { messages: ids(messages.data), comments: ids(comments.data) };
}

/** Saves an incoming message. Returns false when Meta sent it before (webhooks are retried). */
async function saveIncoming(
  conversationId: string,
  message: { metaId: string; kind: string; body: string; at: Date; media?: Record<string, string> | null }
) {
  const db = serviceClient();
  const { data, error } = await db
    .from("messages")
    .insert({
      conversation_id: conversationId,
      direction: "in",
      sender: "customer",
      kind: message.kind,
      body: message.body.slice(0, 4096),
      meta_id: message.metaId,
      status: "received",
      media: message.media ?? null,
      created_at: message.at.toISOString()
    })
    .select("id")
    .maybeSingle();
  if (error?.code === "23505") return null;
  if (error) throw new Error(`a message couldn't be saved (${error.message})`);
  const preview = message.body || (message.kind === "text" ? "" : `[${message.kind}]`);
  await db.rpc("bump_conversation", {
    p_conversation: conversationId,
    p_from_customer: true,
    p_at: message.at.toISOString(),
    p_preview: preview
  });
  return (data?.id as string) ?? null;
}

/** Whether a rule may answer this contact now (see autoReplyRoom). Counts only replies that went out. */
async function autoReplyAllowed(contactId: string, ruleId: string, now = new Date()) {
  const { data } = await serviceClient()
    .from("rule_log")
    .select("rule_id, created_at")
    .eq("contact_id", contactId)
    .eq("outcome", "sent")
    .gte("created_at", new Date(now.getTime() - 3_600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(autoReplyLimits.perHour);
  return autoReplyRoom(data ?? [], ruleId, now);
}

/** A comment author's comments in the last hour: past 10, their comments get no more auto-replies. */
async function commentFlood(channel: Channel, authorId: string, now = new Date()) {
  if (!authorId) return false;
  const { count } = await serviceClient()
    .from("comments")
    .select("id", { count: "exact", head: true })
    .eq("channel", channel)
    .eq("author_id", authorId)
    .gte("created_at", new Date(now.getTime() - 3_600_000).toISOString());
  return (count ?? 0) > 10;
}

/**
 * The rules to try, in order. While the subscription is paused a matching rule still saves its lead; the callers
 * check sendingPaused() before anything is sent.
 */
async function activeRules(channel: Channel, trigger: "message" | "comment") {
  const { data } = await serviceClient()
    .from("rules")
    .select(
      "id, name, keywords, match, action, reply, private_reply, template_id, flow_id, post_ids, followers_only, save_lead, position, active"
    )
    .eq("channel", channel)
    .eq("trigger", trigger)
    .eq("active", true)
    .order("position");
  return (data ?? []) as RuleRow[];
}

/* WhatsApp --------------------------------------------------------------------------------------------------------- */

async function onWhatsAppMessage(event: Event<"wa_message">) {
  const connection = await getConnection("whatsapp");
  if (!connection.details.phoneNumberId || event.phoneNumberId !== connection.details.phoneNumberId) return;
  const db = serviceClient();
  const { contactId, conversationId } = await ensureConversation("whatsapp", event.from, event.profileName);
  const messageId = await saveIncoming(conversationId, {
    metaId: event.id,
    kind: event.kind,
    body: event.text,
    at: event.at
  });
  if (!messageId) return;

  if (event.media) {
    try {
      await keepWhatsAppMedia(messageId, event.media);
    } catch (error) {
      await addLog(
        "media",
        `A received file wasn't kept: ${error instanceof Error ? error.message : "unknown error"}`,
        {
          channel: "whatsapp",
          level: "error"
        }
      );
    }
  }

  const opt = event.kind === "text" ? optKeyword(event.text) : null;
  if (opt === "stop") {
    await db.from("contacts").update({ opted_out: true, opted_in: false }).eq("id", contactId);
    await addLog("messaging", "A customer replied STOP and was opted out.", { channel: "whatsapp" });
    return;
  }
  if (opt === "start") {
    await db.from("contacts").update({ opted_out: false, opted_in: true }).eq("id", contactId);
    await addLog("messaging", "A customer replied START and was opted back in.", { channel: "whatsapp" });
  } else {
    // People who write to the business count as opted in, unless they opted out.
    await db.from("contacts").update({ opted_in: true }).eq("id", contactId).eq("opted_out", false);
  }

  if (event.flow) {
    await completeFlowSession(event.flow.token, event.flow.answers, contactId);
    return;
  }

  const captured = await leadFromAdOrLink(event, contactId);
  const replied = await runWhatsAppRules(event, conversationId, contactId, captured);
  if (!replied) await maybeSendAway(conversationId);
}

/** Saves a lead when the message came from a click-to-WhatsApp ad or a lead link. */
async function leadFromAdOrLink(event: Event<"wa_message">, contactId: string) {
  const need = withoutLinkCode(event.text);
  if (event.ad) {
    const { id, url, headline, click } = event.ad;
    const lead = { source: "ad" as const, contactId, detail: headline || "Ad", need, ad: { id, url, headline, click } };
    return Boolean(await captureLead(lead, "whatsapp"));
  }
  const linkCode = linkCodeIn(event.text);
  return Boolean(linkCode && (await captureLead({ source: "link", contactId, linkCode, need }, "whatsapp")));
}

async function keepWhatsAppMedia(messageId: string, media: { id: string; mime: string; filename: string }) {
  const account = await whatsappAccount();
  if (!account) return;
  if (!isKeptType(media.mime)) {
    await addLog("media", `A received file type (${media.mime || "unknown"}) isn't kept.`, { channel: "whatsapp" });
    return;
  }
  const download = await downloadMedia(account, media.id, maxHeldBytes);
  if (!download.ok && download.error.message === "The file is too large to keep.") {
    await addLog("media", `A received file over ${heldLimitText} wasn't kept. The message is in the chat without it.`, {
      channel: "whatsapp"
    });
    return;
  }
  if (!download.ok) {
    await addLog("media", `A received file couldn't be downloaded: ${explainGraphError(download.error)}`, {
      channel: "whatsapp",
      level: "error"
    });
    return;
  }
  const path = await storeMedia("whatsapp/in", download.data.blob, download.data.mime || media.mime);
  await serviceClient()
    .from("messages")
    .update({ media: { path, mime: download.data.mime || media.mime, name: media.filename } })
    .eq("id", messageId);
}

async function completeFlowSession(token: string, answers: Record<string, unknown>, contactId: string) {
  if (!token) return;
  const db = serviceClient();
  const { data: session } = await db
    .from("flow_sessions")
    .select("id, flows(name, category, screens)")
    .eq("token", token)
    .maybeSingle();
  if (!session) return;
  const flow = session.flows as unknown as { name: string; category: string; screens: unknown[] } | null;
  const screen = flow?.screens?.[0];
  const labelled = isFlowScreen(screen)
    ? labelAnswers(screen, answers)
    : Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, String(value).slice(0, 500)]));
  await db
    .from("flow_sessions")
    .update({ status: "completed", answers: labelled, completed_at: new Date().toISOString() })
    .eq("id", session.id);
  await addLog("flows", `A customer completed ${flow?.name ?? "a flow"}.`, { channel: "whatsapp" });
  if (flow && isLeadForm(flow.category)) {
    await captureLead(
      { source: "form", contactId, detail: flow.name, need: answerSummary(labelled), answers: labelled },
      "whatsapp"
    );
  }
}

async function runWhatsAppRules(
  event: Event<"wa_message">,
  conversationId: string,
  contactId: string,
  captured: boolean
) {
  const rule = findRule(await activeRules("whatsapp", "message"), event.text);
  if (!rule) return false;
  if (rule.save_lead && !captured) {
    await captureLead({ source: "keyword", contactId, detail: rule.name, need: event.text }, "whatsapp");
  }
  if (await sendingPaused()) return false;
  // Counts as handled, so the away message doesn't go out instead.
  if (!(await autoReplyAllowed(contactId, rule.id))) return true;
  const note = `Auto-reply: ${rule.name}`;
  const db = serviceClient();
  let result: SendResult;
  if (rule.action === "template") {
    const { data: template } = await db
      .from("templates")
      .select("id, name, language, status, components")
      .eq("id", rule.template_id ?? "")
      .maybeSingle();
    const { data: settings } = await db.from("settings").select("opt_in_only").maybeSingle();
    if (!template) result = { ok: false, error: "Its template was deleted." };
    else {
      const shape = templateShape((template as TemplateRow).components);
      const name = event.profileName || "there";
      result = shape.needsMedia
        ? { ok: false, error: "Templates with a media header can't be used in rules." }
        : await sendWhatsAppTemplate(
            event.from,
            template as TemplateRow,
            { body: Array.from({ length: shape.bodyVariables }, () => name) },
            { sender: "auto", note, optInOnly: Boolean(settings?.opt_in_only) }
          );
    }
  } else if (rule.action === "flow") {
    const { data: flow } = await db
      .from("flows")
      .select("id, meta_id, name, status, screens")
      .eq("id", rule.flow_id ?? "")
      .maybeSingle();
    result = flow
      ? await sendWhatsAppFlow(event.from, flow as FlowRow, { sender: "auto", note, body: rule.reply || undefined })
      : { ok: false, error: "Its flow was deleted." };
  } else {
    result = await sendWhatsAppText(conversationId, fillReply(rule.reply, { name: event.profileName }), {
      sender: "auto",
      note
    });
  }
  await addRuleLog({
    ruleId: rule.id,
    ruleName: rule.name,
    channel: "whatsapp",
    contactId,
    outcome: result.ok ? "sent" : "failed",
    detail: result.ok ? "Replied." : result.error
  });
  return true;
}

async function maybeSendAway(conversationId: string) {
  if (await sendingPaused()) return;
  const db = serviceClient();
  const [{ data: settings }, { data: chat }] = await Promise.all([
    db.from("settings").select("away_on, away_text, away_hours, time_zone").maybeSingle(),
    db.from("conversations").select("away_sent_at").eq("id", conversationId).maybeSingle()
  ]);
  if (!settings) return;
  const now = new Date();
  const away = {
    away_on: Boolean(settings.away_on),
    away_text: String(settings.away_text ?? ""),
    away_hours: settings.away_hours as OpeningDay[],
    time_zone: String(settings.time_zone ?? "UTC")
  };
  if (!shouldSendAway(away, chat?.away_sent_at ?? null, now)) return;
  await db.from("conversations").update({ away_sent_at: now.toISOString() }).eq("id", conversationId);
  const result = await sendWhatsAppText(conversationId, away.away_text, { sender: "auto", note: "Away message" });
  if (!result.ok)
    await addLog("automation", `The away message wasn't sent: ${result.error}`, {
      channel: "whatsapp",
      level: "error"
    });
}

/**
 * WhatsApp delivery receipts (sent, delivered, read, failed) for messages and campaign recipients. A status only moves
 * forward, so receipts arriving out of order or twice change nothing. All receipts of one kind are one update.
 */
async function onWhatsAppStatuses(receipts: Event<"wa_status">[]) {
  const db = serviceClient();
  for (const receipt of receipts.filter((item) => item.status === "failed" && item.id)) {
    const error = (receipt.error || "WhatsApp couldn't deliver it.").slice(0, 500);
    await db.from("messages").update({ status: "failed", error }).eq("meta_id", receipt.id);
    await db
      .from("campaign_recipients")
      .update({ status: "failed", error })
      .eq("meta_id", receipt.id)
      .in("status", ["pending", "sent"]);
  }
  for (const status of statusOrder.slice(1)) {
    const ids = receipts.filter((item) => item.status === status && item.id).map((item) => item.id);
    if (ids.length === 0) continue;
    const earlier = statusOrder.slice(0, statusOrder.indexOf(status));
    for (let start = 0; start < ids.length; start += 200) {
      const chunk = ids.slice(start, start + 200);
      await db.from("messages").update({ status }).in("meta_id", chunk).in("status", earlier);
      await db
        .from("campaign_recipients")
        .update({ status })
        .in("meta_id", chunk)
        .in("status", ["pending", ...earlier]);
    }
  }
}

async function onTemplateStatus(event: Event<"wa_template">) {
  const db = serviceClient();
  const update = { status: event.status || "PENDING", reason: event.reason === "NONE" ? "" : event.reason };
  const { data } = await db.from("templates").update(update).eq("meta_id", event.templateId).select("id");
  if ((data?.length ?? 0) === 0 && event.name) {
    await db.from("templates").update(update).eq("name", event.name).eq("language", event.language);
  }
  await addLog("templates", `Template ${event.name || event.templateId} is now ${update.status.toLowerCase()}.`, {
    channel: "whatsapp"
  });
}

/* Instagram and Messenger ----------------------------------------------------------------------------------------- */

async function accountIds(channel: "facebook" | "instagram") {
  if (channel === "facebook") {
    const account = await facebookAccount();
    return account ? [account.pageId] : [];
  }
  const connection = await getConnection("instagram");
  return [connection.details.userId, connection.details.appScopedId].filter((id): id is string => Boolean(id));
}

async function onDirectMessage(event: Event<"dm">) {
  const ours = await accountIds(event.channel);
  if (!ours.includes(event.accountId) && !ours.includes(event.echo ? event.senderId : event.recipientId)) return;
  if (event.echo) {
    const app = await metaApp();
    if (event.appId && app.appId && event.appId === app.appId) return;
    const { conversationId } = await ensureConversation(event.channel, event.recipientId);
    const db = serviceClient();
    const { error } = await db.from("messages").insert({
      conversation_id: conversationId,
      direction: "out",
      sender: "team",
      kind: "text",
      body: event.text.slice(0, 4096),
      note: "Sent from Meta's own inbox",
      meta_id: event.id,
      status: "sent",
      created_at: event.at.toISOString()
    });
    if (!error) {
      await db.rpc("bump_conversation", {
        p_conversation: conversationId,
        p_from_customer: false,
        p_at: event.at.toISOString(),
        p_preview: event.text
      });
    }
    return;
  }

  const { contactId, conversationId, created } = await ensureConversation(event.channel, event.senderId);
  const attachment = event.attachments[0];
  const messageId = await saveIncoming(conversationId, {
    metaId: event.id,
    kind: event.text ? "text" : (attachment?.type ?? "text"),
    body: event.text,
    at: event.at,
    media: attachment?.url ? { url: attachment.url, mime: attachment.type } : null
  });
  if (!messageId) return;

  let followsBusiness: boolean | null = null;
  if (event.channel === "facebook" && created) {
    const account = await facebookAccount();
    const name = account ? await facebookProfile(account, event.senderId) : "";
    if (name) await serviceClient().from("contacts").update({ name }).eq("id", contactId);
  }
  if (event.channel === "instagram") {
    const account = await instagramAccount();
    const profile = account ? await instagramProfile(account, event.senderId) : null;
    if (profile) {
      followsBusiness = profile.followsBusiness;
      if (created) {
        await serviceClient()
          .from("contacts")
          .update({ name: profile.name, username: profile.username })
          .eq("id", contactId);
      }
    }
  }

  const rule = findRule(await activeRules(event.channel, "message"), event.text);
  if (!rule) return;
  const notForThem = rule.followers_only && followsBusiness !== true;
  if (rule.save_lead && !notForThem) {
    await captureLead({ source: "keyword", contactId, detail: rule.name, need: event.text }, event.channel);
  }
  if (await sendingPaused()) return;
  if (!(await autoReplyAllowed(contactId, rule.id))) return;
  if (notForThem) {
    await addRuleLog({
      ruleId: rule.id,
      ruleName: rule.name,
      channel: event.channel,
      contactId,
      outcome: "skipped",
      detail:
        followsBusiness === false ? "The sender doesn't follow the account." : "Instagram didn't say if they follow."
    });
    return;
  }
  const { data: contact } = await serviceClient()
    .from("contacts")
    .select("name, username")
    .eq("id", contactId)
    .maybeSingle();
  const text = fillReply(rule.reply, { name: contact?.name ?? "", username: contact?.username ?? "" });
  const result = text
    ? await sendDirectReply(conversationId, text, { sender: "auto", note: `Auto-reply: ${rule.name}` })
    : ({ ok: false, error: "The rule has no reply text." } as const);
  await addRuleLog({
    ruleId: rule.id,
    ruleName: rule.name,
    channel: event.channel,
    contactId,
    outcome: result.ok ? "sent" : "failed",
    detail: result.ok ? "Replied." : result.error
  });
}

async function onComment(event: Event<"comment">) {
  const ours = await accountIds(event.channel);
  if (!ours.includes(event.accountId)) return;
  const db = serviceClient();
  if (event.verb === "remove") {
    await db.from("comments").delete().eq("meta_id", event.id);
    return;
  }
  if (event.verb === "hide" || event.verb === "unhide") {
    await db
      .from("comments")
      .update({ hidden: event.verb === "hide" })
      .eq("meta_id", event.id);
    return;
  }
  if (event.verb === "edited") {
    await db.from("comments").update({ body: event.text }).eq("meta_id", event.id);
    return;
  }
  const fromBusiness = ours.includes(event.fromId);
  const { error } = await db.from("comments").insert({
    channel: event.channel,
    post_meta_id: event.postId,
    meta_id: event.id,
    parent_meta_id: event.parentId,
    author_id: event.fromId,
    author_name: event.fromName,
    body: event.text,
    from_business: fromBusiness,
    created_at: event.at.toISOString()
  });
  if (error?.code === "23505" || fromBusiness) return;
  if (error) throw new Error(`a comment couldn't be saved (${error.message})`);

  const rule = findRule(await activeRules(event.channel, "comment"), event.text, event.postId);
  if (!rule) return;
  if (await commentFlood(event.channel, event.fromId)) return;
  const person = event.channel === "instagram" ? { username: event.fromName } : { name: event.fromName };
  if (rule.save_lead && event.fromId) {
    await captureLead(
      {
        source: "keyword",
        channel: event.channel,
        externalId: event.fromId,
        ...person,
        detail: rule.name,
        need: event.text
      },
      event.channel
    );
  }
  if (await sendingPaused()) return;
  const problems: string[] = [];
  const publicText = fillReply(rule.reply, person);
  if (publicText) {
    const reply =
      event.channel === "facebook"
        ? await facebookAccount().then((account) =>
            account ? replyToFacebookComment(account, event.id, publicText) : null
          )
        : await instagramAccount().then((account) =>
            account ? replyToInstagramComment(account, event.id, publicText) : null
          );
    if (!reply) problems.push(`${event.channel === "facebook" ? "Facebook" : "Instagram"} isn't connected.`);
    else if (!reply.ok) problems.push(`Public reply: ${explainGraphError(reply.error)}`);
    else {
      await db.from("comments").insert({
        channel: event.channel,
        post_meta_id: event.postId,
        meta_id: reply.data.id,
        parent_meta_id: event.id,
        author_name: "You",
        body: publicText,
        from_business: true
      });
    }
  }
  const privateText = fillReply(rule.private_reply, person);
  if (privateText) {
    const sent = await sendPrivateReply(
      event.channel,
      event.id,
      { id: event.fromId, name: event.fromName },
      privateText,
      { sender: "auto", note: `Auto-reply: ${rule.name}` }
    );
    if (sent.ok) await db.from("comments").update({ private_replied: true }).eq("meta_id", event.id);
    else problems.push(`Private reply: ${sent.error}`);
  }
  await addRuleLog({
    ruleId: rule.id,
    ruleName: rule.name,
    channel: event.channel,
    contactId: null,
    outcome: problems.length > 0 ? "failed" : "sent",
    detail: problems.length > 0 ? problems.join(" ") : "Replied."
  });
}
