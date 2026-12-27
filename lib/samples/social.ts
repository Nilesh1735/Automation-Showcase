import { addDays, clampWhole, cleanText, dateString, isRecord, makeId, minutesAgo } from "@/lib/samples/common";
import {
  atNames,
  type CollabInvite,
  type Collaborator,
  collabAnswers,
  isCollabInvite,
  isCollaborator,
  readCollaborators
} from "@/lib/samples/social-collabs";
import {
  answerSummary,
  captureLead,
  defaultLeads,
  isLead,
  isLeadLink,
  isLeadSettings,
  type Lead,
  type LeadLink,
  type LeadSettings,
  linkIn,
  linkMessage,
  openLeadFor,
  withoutLinkCode
} from "@/lib/samples/social-leads";

/**
 * The social inbox sample: WhatsApp, Instagram and Facebook messages, comments, campaigns, templates, flows and
 * auto-reply rules in one place, plus posting to several accounts from one screen. Pure functions over one data
 * object, kept in the visitor's own browser. Nothing is sent to WhatsApp, Instagram or Facebook.
 */

export const channels = ["whatsapp", "instagram", "facebook"] as const;
export type Channel = (typeof channels)[number];
export type PostChannel = Exclude<Channel, "whatsapp">;
export const postChannels: PostChannel[] = ["instagram", "facebook"];

export const channelNames: Record<Channel, string> = { whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook" };
/** What a channel calls a private chat. */
export const chatNames: Record<Channel, string> = { whatsapp: "chat", instagram: "direct message", facebook: "Messenger chat" };

export const contactTags = ["AC service", "Home repairs"] as const;

export type Contact = { id: string; name: string; tag: string; optedOut: boolean; optedIn: boolean };

export type MessageFrom = "customer" | "team" | "auto";
/** `note` says how a message went out: a template, a flow, an auto-reply rule, a campaign or a private reply. */
export type Message = { id: string; from: MessageFrom; text: string; at: string; note?: string };
export type ConversationStatus = "open" | "pending" | "resolved";
export const conversationStatuses: ConversationStatus[] = ["open", "pending", "resolved"];
export type Conversation = {
  id: string;
  channel: Channel;
  contactId: string;
  status: ConversationStatus;
  /** A team member's id, or "" when nobody is assigned. */
  assignee: string;
  messages: Message[];
  unread: number;
};

export const templateCategories = ["marketing", "utility", "authentication"] as const;
export type TemplateCategory = (typeof templateCategories)[number];
export type TemplateStatus = "approved" | "waiting" | "rejected";
export type Template = {
  id: string;
  name: string;
  category: TemplateCategory;
  language: string;
  body: string;
  status: TemplateStatus;
  /** Why a template was rejected. */
  reason: string;
};

export type Campaign = {
  id: string;
  name: string;
  templateId: string;
  /** "all" or a contact tag. */
  audience: string;
  status: "completed" | "scheduled" | "draft";
  createdAt: string;
  sendAt: string;
  sent: number;
  skipped: number;
};

export type RuleTrigger = "message" | "comment";
export type RuleAction = "text" | "template" | "flow" | "public" | "private";
export type Rule = {
  id: string;
  channel: Channel;
  trigger: RuleTrigger;
  name: string;
  /** Empty means any message or comment. */
  keywords: string[];
  match: "contains" | "exact";
  priority: number;
  action: RuleAction;
  reply: string;
  templateId: string;
  flowId: string;
  /** For comment rules: one post's id, or "" for every post. */
  postId: string;
  active: boolean;
  /** Whoever sets the rule off becomes a lead. */
  saveLead: boolean;
};

export const flowFields = [
  "Name",
  "Service needed",
  "Area",
  "Preferred day",
  "Best time to call",
  "How was the visit?",
  "Anything to fix?"
] as const;
export const flowCategories = ["Appointment booking", "Lead form", "Customer support", "Sign in"] as const;
/** Forms whose answers make a lead: bookings and lead forms, not support or feedback. */
export const isLeadForm = (category: string) => category === "Appointment booking" || category === "Lead form";
export type FlowStatus = "draft" | "published" | "retired";
export type Flow = { id: string; name: string; category: string; status: FlowStatus; fields: string[]; createdAt: string };
export type FlowSession = {
  id: string;
  flowId: string;
  contactId: string;
  status: "sent" | "completed";
  answers: Record<string, string>;
  createdAt: string;
  completedAt: string;
};

export const postTypes = ["text", "photo", "video", "reel", "story", "carousel"] as const;
export type PostType = (typeof postTypes)[number];
export const postTypeNames: Record<PostType, string> = {
  text: "Text only",
  photo: "Photo",
  video: "Video",
  reel: "Reel",
  story: "Story",
  carousel: "Carousel"
};
export type CommentReply = { id: string; text: string; at: string; private: boolean; auto: boolean };
export type PostComment = { id: string; contactId: string; text: string; at: string; hidden: boolean; replies: CommentReply[] };
export type PostStatus = "published" | "scheduled" | "draft" | "failed";
export type Post = {
  id: string;
  channel: PostChannel;
  type: PostType;
  caption: string;
  status: PostStatus;
  /** When it was published, or is due to be. */
  at: string;
  /** Why it failed. */
  reason: string;
  /** Posts made together from Cross-post share a group. */
  group: string;
  comments: PostComment[];
  /** Instagram accounts invited to share the post, for a brand collab. */
  collaborators?: Collaborator[];
  paidPartnership?: boolean;
};

export const facebookPermissions = [
  "See your Pages",
  "Read posts and comments",
  "Read visitors' comments",
  "Reply to, hide and delete comments",
  "Publish posts",
  "Messenger inbox",
  "Receive new comments and messages live"
] as const;
export type FacebookPermission = (typeof facebookPermissions)[number];

export type Accounts = {
  whatsapp: { connected: boolean; label: string };
  instagram: { connected: boolean; label: string; expires: string };
  facebook: { connected: boolean; label: string; permissions: Record<string, boolean> };
};

export const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type OpeningDay = { day: string; open: boolean; from: string; to: string };
export type WhatsAppSettings = {
  /** On: templates go only to contacts who opted in. Off: to everyone who hasn't opted out. */
  optInOnly: boolean;
  awayOn: boolean;
  awayText: string;
  hours: OpeningDay[];
  /** An open chat waiting longer than this for a reply is marked "Reply due". */
  replyWithinMinutes: number;
};

export type LogArea = "leads" | "whatsapp" | "instagram" | "facebook" | "posting" | "team";
export type LogEntry = { id: string; at: string; area: LogArea; level: "info" | "error"; text: string };
export type TeamMember = { id: string; name: string };

export type SocialData = {
  version: 1;
  contacts: Contact[];
  conversations: Conversation[];
  templates: Template[];
  campaigns: Campaign[];
  rules: Rule[];
  flows: Flow[];
  sessions: FlowSession[];
  posts: Post[];
  collabInvites: CollabInvite[];
  leads: Lead[];
  leadLinks: LeadLink[];
  leadSettings: LeadSettings;
  accounts: Accounts;
  settings: WhatsAppSettings;
  team: TeamMember[];
  savedReplies: string[];
  log: LogEntry[];
};

/** What an action did: the new data, plus a line to show the visitor (an error, or a note when it worked). */
export type Change = { data: SocialData; error?: string; note?: string };

const sampleAnswers: Record<string, string> = {
  "Service needed": "AC service",
  Area: "North zone",
  "Preferred day": "Tomorrow",
  "Best time to call": "Evening",
  "How was the visit?": "Good",
  "Anything to fix?": "No"
};

/* ---------- Small helpers ---------- */

function logged(data: SocialData, area: LogArea, text: string, now: Date, level: LogEntry["level"] = "info"): LogEntry[] {
  return [{ id: makeId("log"), at: now.toISOString(), area, level, text }, ...data.log].slice(0, 80);
}

export function contactName(data: SocialData, contactId: string) {
  return data.contacts.find((contact) => contact.id === contactId)?.name ?? "Unknown contact";
}

export function memberName(data: SocialData, memberId: string) {
  return data.team.find((member) => member.id === memberId)?.name ?? "";
}

export function templateById(data: SocialData, templateId: string) {
  return data.templates.find((template) => template.id === templateId) ?? null;
}

export function flowById(data: SocialData, flowId: string) {
  return data.flows.find((flow) => flow.id === flowId) ?? null;
}

export function postById(data: SocialData, postId: string) {
  return data.posts.find((post) => post.id === postId) ?? null;
}

/** Fills {{1}} with the contact's name. Other variables stay as they are. */
export function fillTemplate(body: string, name: string) {
  return body.replaceAll("{{1}}", name);
}

export function lastMessage(conversation: Conversation) {
  return conversation.messages.at(-1) ?? null;
}

export function lastCustomerMessage(conversation: Conversation) {
  return conversation.messages.findLast((message) => message.from === "customer") ?? null;
}

/** WhatsApp allows free text only within 24 hours of the customer's last message; after that, only a template. */
export function canSendText(conversation: Conversation | null, now: Date) {
  if (!conversation) return false;
  if (conversation.channel !== "whatsapp") return true;
  const last = lastCustomerMessage(conversation);
  return Boolean(last) && now.getTime() - new Date(last?.at ?? 0).getTime() < 24 * 60 * 60_000;
}

/** An open chat whose last message is the customer's and older than the reply time. */
export function isReplyDue(conversation: Conversation, settings: WhatsAppSettings, now: Date) {
  const last = lastMessage(conversation);
  if (conversation.status !== "open" || !last || last.from !== "customer") return false;
  return now.getTime() - new Date(last.at).getTime() > settings.replyWithinMinutes * 60_000;
}

export function conversationFor(data: SocialData, channel: Channel, contactId: string) {
  return data.conversations.find((item) => item.channel === channel && item.contactId === contactId) ?? null;
}

/** Adds messages to a contact's chat on a channel, starting the chat if there isn't one, and moves it to the top. */
function withMessages(
  data: SocialData,
  channel: Channel,
  contactId: string,
  messages: Message[],
  change: Partial<Pick<Conversation, "status" | "unread">> = {}
): Conversation[] {
  const existing = conversationFor(data, channel, contactId);
  const conversation: Conversation = existing
    ? { ...existing, ...change, messages: [...existing.messages, ...messages].slice(-60) }
    : { id: makeId("chat"), channel, contactId, status: "open", assignee: "", messages, unread: 0, ...change };
  return [conversation, ...data.conversations.filter((item) => item.id !== conversation.id)];
}

export function isWithinHours(settings: WhatsAppSettings, now: Date) {
  const day = settings.hours[(now.getDay() + 6) % 7];
  if (!day?.open) return false;
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return time >= day.from && time < day.to;
}

/* ---------- Inbox ---------- */

export function sendReply(data: SocialData, conversationId: string, text: string, now: Date, note?: string): Change {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  const clean = cleanText(text, 600);
  if (!conversation || !clean) return { data };
  if (!data.accounts[conversation.channel].connected) {
    return { data, error: `${channelNames[conversation.channel]} isn't connected. Connect it in its settings first.` };
  }
  if (!canSendText(conversation, now)) {
    return { data, error: "It's been more than 24 hours since their last message, so only a template can be sent." };
  }
  const message: Message = { id: makeId("m"), from: "team", text: clean, at: now.toISOString(), ...(note ? { note } : {}) };
  return {
    data: {
      ...data,
      conversations: withMessages(data, conversation.channel, conversation.contactId, [message], {
        status: conversation.status === "resolved" ? "open" : conversation.status,
        unread: 0
      })
    }
  };
}

export function sendTemplateInChat(data: SocialData, conversationId: string, templateId: string, now: Date): Change {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation) return { data };
  return sendDirect(data, { contactId: conversation.contactId, mode: "template", templateId, text: "" }, now);
}

export function setConversationStatus(data: SocialData, conversationId: string, status: ConversationStatus): SocialData {
  return {
    ...data,
    conversations: data.conversations.map((item) => (item.id === conversationId ? { ...item, status } : item))
  };
}

export function assignConversation(data: SocialData, conversationId: string, memberId: string): SocialData {
  return {
    ...data,
    conversations: data.conversations.map((item) => (item.id === conversationId ? { ...item, assignee: memberId } : item))
  };
}

export function markRead(data: SocialData, conversationId: string): SocialData {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation || conversation.unread === 0) return data;
  return {
    ...data,
    conversations: data.conversations.map((item) => (item.id === conversationId ? { ...item, unread: 0 } : item))
  };
}

export function unreadCount(data: SocialData, channel: Channel) {
  return data.conversations.filter((item) => item.channel === channel).reduce((sum, item) => sum + item.unread, 0);
}

/* ---------- Auto-reply rules ---------- */

function words(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Whether a rule's keywords match a message: "contains" matches whole words or phrases, "exact" the whole message. */
export function ruleMatches(rule: Rule, text: string) {
  if (rule.keywords.length === 0) return true;
  const said = words(text).join(" ");
  return rule.keywords.some((keyword) => {
    const wanted = words(keyword).join(" ");
    if (!wanted) return false;
    return rule.match === "exact" ? said === wanted : ` ${said} `.includes(` ${wanted} `);
  });
}

/** The active rule that answers a message or comment: the highest priority wins, then the one listed first. */
export function findRule(data: SocialData, channel: Channel, trigger: RuleTrigger, text: string, postId = "") {
  return (
    data.rules
      .filter((rule) => rule.active && rule.channel === channel && rule.trigger === trigger)
      .filter((rule) => trigger === "message" || !rule.postId || rule.postId === postId)
      .filter((rule) => ruleMatches(rule, text))
      .sort((a, b) => b.priority - a.priority)[0] ?? null
  );
}

/** The reply a rule sends, as a chat message. Template and flow rules need an approved template or a published flow. */
function ruleMessage(data: SocialData, rule: Rule, contactId: string, now: Date): Message | null {
  const name = contactName(data, contactId);
  const base = { id: makeId("m"), from: "auto" as const, at: now.toISOString() };
  if (rule.action === "template") {
    const template = templateById(data, rule.templateId);
    if (template?.status !== "approved") return null;
    return { ...base, text: fillTemplate(template.body, name), note: `Auto-reply: ${rule.name}. Template ${template.name}` };
  }
  if (rule.action === "flow") {
    const flow = flowById(data, rule.flowId);
    if (flow?.status !== "published") return null;
    return { ...base, text: `Form sent: ${flow.name}. Tap to fill it in.`, note: `Auto-reply: ${rule.name}. Flow ${flow.name}` };
  }
  return { ...base, text: fillTemplate(rule.reply, name), note: `Auto-reply: ${rule.name}` };
}

export type RuleOutcome = {
  data: SocialData;
  rule: Rule | null;
  replied: boolean;
  away: boolean;
  conversationId: string;
  /** The lead this added or updated, or "". */
  leadId: string;
};

/**
 * A customer's message arrives: it is added to their chat, then the best matching rule replies. With no match and the
 * away message on outside opening hours (WhatsApp), the away message replies instead. Someone who came from an ad or a
 * lead link, or set off a rule that saves leads, becomes a lead.
 */
export function receiveCustomerMessage(
  data: SocialData,
  channel: Channel,
  contactId: string,
  text: string,
  now: Date,
  ad = ""
): RuleOutcome {
  const clean = cleanText(text, 600);
  const existing = conversationFor(data, channel, contactId);
  if (!clean || !data.contacts.some((contact) => contact.id === contactId)) {
    return { data, rule: null, replied: false, away: false, conversationId: existing?.id ?? "", leadId: "" };
  }
  const incoming: Message = { id: makeId("m"), from: "customer", text: clean, at: now.toISOString() };
  const rule = findRule(data, channel, "message", clean);
  const reply = rule ? ruleMessage(data, rule, contactId, new Date(now.getTime() + 1000)) : null;
  const away =
    !rule && channel === "whatsapp" && data.settings.awayOn && data.settings.awayText.trim() && !isWithinHours(data.settings, now)
      ? {
          id: makeId("m"),
          from: "auto" as const,
          text: data.settings.awayText,
          at: new Date(now.getTime() + 1000).toISOString(),
          note: "Away message"
        }
      : null;
  const messages = [incoming, ...(reply ? [reply] : []), ...(away ? [away] : [])];
  const conversations = withMessages(data, channel, contactId, messages, {
    status: "open",
    unread: (existing?.unread ?? 0) + 1
  });
  const name = contactName(data, contactId);
  let log = data.log;
  if (rule && reply) log = logged({ ...data, log }, channel, `Rule ${rule.name} replied to ${name}.`, now);
  if (rule && !reply) {
    log = logged(
      { ...data, log },
      channel,
      `Rule ${rule.name} matched ${name}'s message, but its ${rule.action} isn't ready to send.`,
      now,
      "error"
    );
  }
  if (away) log = logged({ ...data, log }, channel, `Away message sent to ${name}.`, now);
  const next = { ...data, conversations, log };
  const link = channel === "whatsapp" ? linkIn(data, clean) : null;
  const need = withoutLinkCode(clean);
  const lead = ad
    ? captureLead(next, { contactId, channel, source: "ad", sourceDetail: ad, need }, now)
    : link
      ? captureLead(next, { contactId, channel, source: "link", sourceDetail: link.name, need }, now)
      : rule?.saveLead
        ? captureLead(next, { contactId, channel, source: "keyword", sourceDetail: rule.name, need: clean }, now)
        : null;
  return {
    data: lead?.data ?? next,
    rule,
    replied: Boolean(reply),
    away: Boolean(away),
    conversationId: conversations[0]?.id ?? "",
    leadId: lead?.leadId ?? ""
  };
}

export type RuleInput = Omit<Rule, "id" | "keywords" | "saveLead"> & { keywords: string[] | string; saveLead?: boolean };

export function parseKeywords(value: string[] | string) {
  const list = Array.isArray(value) ? value : value.split(",");
  return [...new Set(list.map((keyword) => cleanText(keyword, 40).toLowerCase()).filter(Boolean))].slice(0, 12);
}

function cleanRule(input: RuleInput, id: string): Rule {
  const trigger: RuleTrigger = input.channel === "whatsapp" ? "message" : input.trigger === "comment" ? "comment" : "message";
  const allowed = ruleActions(input.channel, trigger);
  return {
    id,
    channel: input.channel,
    trigger,
    name: cleanText(input.name, 40) || "Untitled rule",
    keywords: parseKeywords(input.keywords),
    match: input.match === "exact" ? "exact" : "contains",
    priority: clampWhole(input.priority, -9, 99, 0),
    action: allowed.includes(input.action) ? input.action : (allowed[0] ?? "text"),
    reply: cleanText(input.reply, 400),
    templateId: input.templateId,
    flowId: input.flowId,
    postId: trigger === "comment" ? input.postId : "",
    active: input.active,
    saveLead: Boolean(input.saveLead)
  };
}

/** Which replies a rule can send on a channel. */
export function ruleActions(channel: Channel, trigger: RuleTrigger): RuleAction[] {
  if (channel === "whatsapp") return ["text", "template", "flow"];
  return trigger === "comment" ? ["public", "private"] : ["text"];
}

export function saveRule(data: SocialData, input: RuleInput, now: Date, ruleId?: string): SocialData {
  const existing = ruleId ? data.rules.find((rule) => rule.id === ruleId) : null;
  const rule = cleanRule(input, existing?.id ?? makeId("rule"));
  const rules = existing ? data.rules.map((item) => (item.id === rule.id ? rule : item)) : [rule, ...data.rules];
  return { ...data, rules, log: logged(data, rule.channel, `Rule ${rule.name} ${existing ? "updated" : "added"}.`, now) };
}

export function toggleRule(data: SocialData, ruleId: string, now: Date): SocialData {
  const rule = data.rules.find((item) => item.id === ruleId);
  if (!rule) return data;
  return {
    ...data,
    rules: data.rules.map((item) => (item.id === ruleId ? { ...item, active: !item.active } : item)),
    log: logged(data, rule.channel, `Rule ${rule.name} ${rule.active ? "paused" : "turned on"}.`, now)
  };
}

export function duplicateRule(data: SocialData, ruleId: string, now: Date): SocialData {
  const rule = data.rules.find((item) => item.id === ruleId);
  if (!rule) return data;
  const copy: Rule = { ...rule, id: makeId("rule"), name: cleanText(`${rule.name} copy`, 40), active: false };
  const index = data.rules.indexOf(rule);
  const rules = [...data.rules.slice(0, index + 1), copy, ...data.rules.slice(index + 1)];
  return { ...data, rules, log: logged(data, rule.channel, `Rule ${rule.name} copied. The copy starts paused.`, now) };
}

export function deleteRule(data: SocialData, ruleId: string, now: Date): SocialData {
  const rule = data.rules.find((item) => item.id === ruleId);
  if (!rule) return data;
  return {
    ...data,
    rules: data.rules.filter((item) => item.id !== ruleId),
    log: logged(data, rule.channel, `Rule ${rule.name} deleted.`, now)
  };
}

/* ---------- WhatsApp: direct messages and campaigns ---------- */

/** Whether a contact can get a template: never after opting out, and only after opting in when that setting is on. */
export function canMessage(data: SocialData, contact: Contact) {
  if (contact.optedOut) return false;
  return !data.settings.optInOnly || contact.optedIn;
}

export type DirectInput = { contactId: string; mode: "template" | "text"; templateId: string; text: string };

export function sendDirect(data: SocialData, input: DirectInput, now: Date): Change {
  const contact = data.contacts.find((item) => item.id === input.contactId);
  if (!contact) return { data, error: "Pick who to send it to." };
  if (!data.accounts.whatsapp.connected) return { data, error: "WhatsApp isn't connected." };
  const conversation = conversationFor(data, "whatsapp", contact.id);
  let message: Message;
  if (input.mode === "template") {
    const template = templateById(data, input.templateId);
    if (template?.status !== "approved") return { data, error: "Pick an approved template." };
    if (!canMessage(data, contact)) {
      return {
        data,
        error: contact.optedOut
          ? `${contact.name} opted out, so templates aren't sent to them.`
          : `${contact.name} hasn't opted in, and templates go only to contacts who opted in.`
      };
    }
    message = {
      id: makeId("m"),
      from: "team",
      text: fillTemplate(template.body, contact.name),
      at: now.toISOString(),
      note: `Template ${template.name}`
    };
  } else {
    const text = cleanText(input.text, 600);
    if (!text) return { data, error: "Write a message first." };
    if (!canSendText(conversation, now)) {
      return { data, error: `${contact.name} hasn't written in the last 24 hours, so only a template can be sent.` };
    }
    message = { id: makeId("m"), from: "team", text, at: now.toISOString() };
  }
  return {
    data: {
      ...data,
      conversations: withMessages(data, "whatsapp", contact.id, [message], conversation ? {} : { status: "pending" }),
      log: logged(data, "whatsapp", `${message.note ?? "Message"} sent to ${contact.name}.`, now)
    },
    note: `Sent to ${contact.name}.`
  };
}

export function audienceOf(data: SocialData, audience: string) {
  const everyone = data.contacts.filter((contact) => audience === "all" || contact.tag === audience);
  const reachable = everyone.filter((contact) => canMessage(data, contact));
  return { everyone, reachable, skipped: everyone.length - reachable.length };
}

export function audienceName(audience: string) {
  return audience === "all" ? "All contacts" : audience;
}

export type CampaignInput = { name: string; templateId: string; audience: string; sendAt: string | null };

/** Sends a campaign now (a template to everyone in the audience who can get one), or schedules it. */
export function createCampaign(data: SocialData, input: CampaignInput, now: Date): Change {
  const template = templateById(data, input.templateId);
  const name = cleanText(input.name, 50) || "Untitled campaign";
  if (!template) return { data, error: "Pick a template." };
  const audience =
    input.audience === "all" || contactTags.includes(input.audience as (typeof contactTags)[number]) ? input.audience : "all";
  const later = input.sendAt && new Date(input.sendAt).getTime() > now.getTime() ? new Date(input.sendAt).toISOString() : null;
  const campaign: Campaign = {
    id: makeId("campaign"),
    name,
    templateId: template.id,
    audience,
    status: later ? "scheduled" : "draft",
    createdAt: now.toISOString(),
    sendAt: later ?? now.toISOString(),
    sent: 0,
    skipped: 0
  };
  const added = { ...data, campaigns: [campaign, ...data.campaigns] };
  if (later) {
    return { data: { ...added, log: logged(data, "whatsapp", `Campaign ${name} scheduled.`, now) }, note: `${name} is scheduled.` };
  }
  return sendCampaign(added, campaign.id, now);
}

export function sendCampaign(data: SocialData, campaignId: string, now: Date): Change {
  const campaign = data.campaigns.find((item) => item.id === campaignId);
  if (!campaign || campaign.status === "completed") return { data };
  const template = templateById(data, campaign.templateId);
  if (template?.status !== "approved") {
    return { data, error: `${campaign.name} can't go out until its template is approved.` };
  }
  if (!data.accounts.whatsapp.connected) return { data, error: "WhatsApp isn't connected." };
  const { reachable, skipped } = audienceOf(data, campaign.audience);
  let next = data;
  for (const contact of reachable) {
    const message: Message = {
      id: makeId("m"),
      from: "team",
      text: fillTemplate(template.body, contact.name),
      at: now.toISOString(),
      note: `Campaign ${campaign.name}`
    };
    const existing = conversationFor(next, "whatsapp", contact.id);
    next = { ...next, conversations: withMessages(next, "whatsapp", contact.id, [message], existing ? {} : { status: "resolved" }) };
  }
  const done: Campaign = { ...campaign, status: "completed", sendAt: now.toISOString(), sent: reachable.length, skipped };
  return {
    data: {
      ...next,
      campaigns: next.campaigns.map((item) => (item.id === campaignId ? done : item)),
      log: logged(next, "whatsapp", `Campaign ${campaign.name} sent to ${reachable.length}. Skipped ${skipped}.`, now)
    },
    note: `${campaign.name} sent to ${reachable.length} ${reachable.length === 1 ? "contact" : "contacts"}.`
  };
}

export function cancelCampaign(data: SocialData, campaignId: string, now: Date): SocialData {
  const campaign = data.campaigns.find((item) => item.id === campaignId);
  if (campaign?.status !== "scheduled") return data;
  return {
    ...data,
    campaigns: data.campaigns.map((item) => (item.id === campaignId ? { ...item, status: "draft" } : item)),
    log: logged(data, "whatsapp", `Campaign ${campaign.name} moved back to drafts.`, now)
  };
}

/* ---------- WhatsApp: templates ---------- */

export function isTemplateName(name: string) {
  return /^[a-z0-9_]{3,40}$/.test(name);
}

export type TemplateInput = { name: string; category: string; language: string; body: string };

/** A new or edited template goes to Meta for approval, so it waits. */
export function saveTemplate(data: SocialData, input: TemplateInput, now: Date, templateId?: string): Change {
  const name = input.name.trim().toLowerCase();
  if (!isTemplateName(name)) return { data, error: "Use 3 to 40 lower-case letters, numbers or underscores, like visit_reminder." };
  if (data.templates.some((template) => template.name === name && template.id !== templateId)) {
    return { data, error: `There's already a template called ${name}.` };
  }
  const body = cleanText(input.body, 500);
  if (!body) return { data, error: "Write the message text." };
  const category = templateCategories.includes(input.category as TemplateCategory) ? (input.category as TemplateCategory) : "utility";
  const template: Template = {
    id: templateId ?? makeId("template"),
    name,
    category,
    language: input.language === "Hindi" ? "Hindi" : "English",
    body,
    status: "waiting",
    reason: ""
  };
  const templates = templateId ? data.templates.map((item) => (item.id === templateId ? template : item)) : [template, ...data.templates];
  return {
    data: { ...data, templates, log: logged(data, "whatsapp", `Template ${name} sent for approval.`, now) },
    note: `${name} is waiting for approval.`
  };
}

/** In this sample, checking approval approves every waiting template. */
export function checkApprovals(data: SocialData, now: Date): Change {
  const waiting = data.templates.filter((template) => template.status === "waiting");
  if (waiting.length === 0) return { data, note: "No templates are waiting." };
  return {
    data: {
      ...data,
      templates: data.templates.map((template) => (template.status === "waiting" ? { ...template, status: "approved" } : template)),
      log: logged(data, "whatsapp", `Approved: ${waiting.map((template) => template.name).join(", ")}.`, now)
    },
    note: `${waiting.length} ${waiting.length === 1 ? "template" : "templates"} approved.`
  };
}

export function deleteTemplate(data: SocialData, templateId: string, now: Date): Change {
  const template = templateById(data, templateId);
  if (!template) return { data };
  const usedBy = data.rules.find((rule) => rule.action === "template" && rule.templateId === templateId);
  if (usedBy) return { data, error: `Rule ${usedBy.name} sends ${template.name}. Change the rule first.` };
  return {
    data: {
      ...data,
      templates: data.templates.filter((item) => item.id !== templateId),
      log: logged(data, "whatsapp", `Template ${template.name} deleted.`, now)
    }
  };
}

/* ---------- WhatsApp: flows ---------- */

export type FlowInput = { name: string; category: string; fields: string[] };

export function addFlow(data: SocialData, input: FlowInput, now: Date): Change {
  const name = input.name.trim().toLowerCase();
  if (!isTemplateName(name)) return { data, error: "Use 3 to 40 lower-case letters, numbers or underscores, like book_a_visit." };
  if (data.flows.some((flow) => flow.name === name)) return { data, error: `There's already a flow called ${name}.` };
  const fields = flowFields.filter((field) => input.fields.includes(field));
  if (fields.length === 0) return { data, error: "Pick at least one question." };
  const flow: Flow = {
    id: makeId("flow"),
    name,
    category: flowCategories.includes(input.category as (typeof flowCategories)[number]) ? input.category : flowCategories[0],
    status: "draft",
    fields,
    createdAt: now.toISOString()
  };
  return { data: { ...data, flows: [flow, ...data.flows], log: logged(data, "whatsapp", `Flow ${name} saved as a draft.`, now) } };
}

export function setFlowStatus(data: SocialData, flowId: string, status: FlowStatus, now: Date): SocialData {
  const flow = flowById(data, flowId);
  if (!flow) return data;
  const allowed = (flow.status === "draft" && status === "published") || (flow.status === "published" && status === "retired");
  if (!allowed) return data;
  return {
    ...data,
    flows: data.flows.map((item) => (item.id === flowId ? { ...item, status } : item)),
    log: logged(data, "whatsapp", `Flow ${flow.name} ${status === "published" ? "published" : "retired"}.`, now)
  };
}

export function deleteFlow(data: SocialData, flowId: string, now: Date): Change {
  const flow = flowById(data, flowId);
  if (flow?.status !== "draft") return { data };
  const usedBy = data.rules.find((rule) => rule.action === "flow" && rule.flowId === flowId);
  if (usedBy) return { data, error: `Rule ${usedBy.name} sends ${flow.name}. Change the rule first.` };
  return {
    data: {
      ...data,
      flows: data.flows.filter((item) => item.id !== flowId),
      log: logged(data, "whatsapp", `Flow ${flow.name} deleted.`, now)
    }
  };
}

export function sendFlow(data: SocialData, flowId: string, contactId: string, now: Date): Change {
  const flow = flowById(data, flowId);
  const contact = data.contacts.find((item) => item.id === contactId);
  if (!flow || !contact) return { data };
  if (flow.status !== "published") return { data, error: "Only published flows can be sent." };
  if (!canSendText(conversationFor(data, "whatsapp", contactId), now)) {
    return { data, error: `${contact.name} hasn't written in the last 24 hours. Send a template first.` };
  }
  const session: FlowSession = {
    id: makeId("session"),
    flowId,
    contactId,
    status: "sent",
    answers: {},
    createdAt: now.toISOString(),
    completedAt: ""
  };
  const message: Message = {
    id: makeId("m"),
    from: "team",
    text: `Form sent: ${flow.name}. Tap to fill it in.`,
    at: now.toISOString(),
    note: `Flow ${flow.name}`
  };
  return {
    data: {
      ...data,
      sessions: [session, ...data.sessions].slice(0, 40),
      conversations: withMessages(data, "whatsapp", contactId, [message]),
      log: logged(data, "whatsapp", `Flow ${flow.name} sent to ${contact.name}.`, now)
    },
    note: `${flow.name} sent to ${contact.name}.`
  };
}

/** The customer fills in the form. In this sample the answers are made up. Bookings and lead forms make a lead. */
export function completeSession(data: SocialData, sessionId: string, now: Date): SocialData {
  const session = data.sessions.find((item) => item.id === sessionId);
  const flow = session ? flowById(data, session.flowId) : null;
  if (session?.status !== "sent" || !flow) return data;
  const name = contactName(data, session.contactId);
  const answers = Object.fromEntries(flow.fields.map((field) => [field, field === "Name" ? name : (sampleAnswers[field] ?? "Yes")]));
  const message: Message = {
    id: makeId("m"),
    from: "customer",
    text: `Form filled in: ${Object.entries(answers)
      .map(([field, answer]) => `${field} ${answer}`)
      .join(", ")}.`,
    at: now.toISOString(),
    note: `Flow ${flow.name}`
  };
  const next: SocialData = {
    ...data,
    sessions: data.sessions.map((item) =>
      item.id === sessionId ? { ...item, status: "completed", answers, completedAt: now.toISOString() } : item
    ),
    conversations: withMessages(data, "whatsapp", session.contactId, [message], { status: "open" }),
    log: logged(data, "whatsapp", `${name} filled in ${flow.name}.`, now)
  };
  if (!isLeadForm(flow.category)) return next;
  const { contactId } = session;
  const need = answerSummary(answers);
  return captureLead(next, { contactId, channel: "whatsapp", source: "form", sourceDetail: flow.name, need, answers }, now).data;
}

/* ---------- WhatsApp: settings, opt-outs and the connection check ---------- */

export function updateSettings(data: SocialData, settings: WhatsAppSettings, now: Date): SocialData {
  const hours = weekDays.map((day, index) => {
    const given = settings.hours[index];
    const time = (value: string | undefined, fallback: string) => (/^\d{2}:\d{2}$/.test(value ?? "") ? (value as string) : fallback);
    return { day, open: Boolean(given?.open), from: time(given?.from, "09:00"), to: time(given?.to, "19:00") };
  });
  return {
    ...data,
    settings: {
      optInOnly: Boolean(settings.optInOnly),
      awayOn: Boolean(settings.awayOn),
      awayText: cleanText(settings.awayText, 300),
      hours,
      replyWithinMinutes: clampWhole(settings.replyWithinMinutes, 5, 1440, 60)
    },
    log: logged(data, "whatsapp", "WhatsApp settings saved.", now)
  };
}

export function setOptStatus(data: SocialData, contactId: string, choice: "in" | "out", now: Date): SocialData {
  const contact = data.contacts.find((item) => item.id === contactId);
  if (!contact) return data;
  return {
    ...data,
    contacts: data.contacts.map((item) =>
      item.id === contactId ? { ...item, optedIn: choice === "in", optedOut: choice === "out" } : item
    ),
    log: logged(data, "whatsapp", `${contact.name} opted ${choice}.`, now)
  };
}

export type CheckStatus = "passed" | "warning" | "failed" | "skipped";
export type Check = { id: string; title: string; status: CheckStatus; detail: string; fix: string };

/** Checks the WhatsApp setup in this sample and says what to fix, most serious first. */
export function runWhatsAppChecks(data: SocialData): Check[] {
  const approved = data.templates.filter((template) => template.status === "approved");
  const rejected = data.templates.filter((template) => template.status === "rejected");
  const waiting = data.templates.filter((template) => template.status === "waiting");
  const active = data.rules.filter((rule) => rule.active && rule.channel === "whatsapp");
  const broken = active.filter((rule) => {
    if (rule.action === "template") return templateById(data, rule.templateId)?.status !== "approved";
    if (rule.action === "flow") return flowById(data, rule.flowId)?.status !== "published";
    return !rule.reply.trim();
  });
  const clashes = active.filter((rule) =>
    active.some(
      (other) =>
        other.id !== rule.id && other.priority === rule.priority && other.keywords.some((keyword) => rule.keywords.includes(keyword))
    )
  );
  const optedOut = data.contacts.filter((contact) => contact.optedOut).length;
  const checks: Check[] = [
    {
      id: "account",
      title: "Business number",
      status: "skipped",
      detail: "This sample isn't linked to a real number, so nothing is sent.",
      fix: ""
    },
    approved.length > 0
      ? {
          id: "approved",
          title: "Approved templates",
          status: "passed",
          detail: `${approved.length} approved, so campaigns can go out.`,
          fix: ""
        }
      : {
          id: "approved",
          title: "Approved templates",
          status: "failed",
          detail: "No approved templates. Campaigns and messages after 24 hours can't go out.",
          fix: "Add a template on the Templates page and wait for approval."
        },
    rejected.length > 0
      ? {
          id: "rejected",
          title: "Rejected templates",
          status: "warning",
          detail: rejected.map((template) => `${template.name}: ${template.reason || "rejected"}`).join(" "),
          fix: "Edit the text on the Templates page and send it for approval again."
        }
      : { id: "rejected", title: "Rejected templates", status: "passed", detail: "None rejected.", fix: "" },
    waiting.length > 0
      ? {
          id: "waiting",
          title: "Templates waiting for approval",
          status: "warning",
          detail: `${waiting.map((template) => template.name).join(", ")} can't be used yet.`,
          fix: "Press Check approval on the Templates page."
        }
      : { id: "waiting", title: "Templates waiting for approval", status: "passed", detail: "None waiting.", fix: "" },
    broken.length > 0
      ? {
          id: "rules",
          title: "Auto-reply rules",
          status: "failed",
          detail: `${broken.map((rule) => rule.name).join(", ")} can't send their reply.`,
          fix: "Approve the template, publish the flow or write the reply, or pause the rule."
        }
      : {
          id: "rules",
          title: "Auto-reply rules",
          status: active.length > 0 ? "passed" : "warning",
          detail: active.length > 0 ? `${active.length} active, all ready to reply.` : "No active rules, so nothing replies on its own.",
          fix: active.length > 0 ? "" : "Turn on a rule on the Automation rules page."
        },
    clashes.length > 0
      ? {
          id: "clashes",
          title: "Rules with the same keyword",
          status: "warning",
          detail: `${clashes.map((rule) => rule.name).join(" and ")} share a keyword and a priority, so the one listed first wins.`,
          fix: "Give one of them a higher priority."
        }
      : { id: "clashes", title: "Rules with the same keyword", status: "passed", detail: "No clashes.", fix: "" },
    data.settings.awayOn && !data.settings.awayText.trim()
      ? {
          id: "away",
          title: "Away message",
          status: "failed",
          detail: "The away message is on but empty.",
          fix: "Write it on the API setup page, or turn it off."
        }
      : {
          id: "away",
          title: "Away message",
          status: "passed",
          detail: data.settings.awayOn ? "On outside opening hours." : "Off.",
          fix: ""
        },
    {
      id: "optout",
      title: "Opt-outs",
      status: "passed",
      detail: `${optedOut} ${optedOut === 1 ? "contact has" : "contacts have"} opted out. Campaigns and templates skip them.`,
      fix: ""
    }
  ];
  const order: Record<CheckStatus, number> = { failed: 0, warning: 1, passed: 2, skipped: 3 };
  return checks.sort((a, b) => order[a.status] - order[b.status]);
}

/* ---------- Comments ---------- */

const replyPermission: FacebookPermission = "Reply to, hide and delete comments";

function commentError(data: SocialData, post: Post) {
  if (!data.accounts[post.channel].connected) return `${channelNames[post.channel]} isn't connected. Connect it in its settings first.`;
  if (post.channel === "facebook" && !data.accounts.facebook.permissions[replyPermission]) {
    return `Facebook refused: the "${replyPermission}" permission is missing. Fix it in Connect and settings.`;
  }
  return "";
}

function updateComment(data: SocialData, postId: string, commentId: string, change: (comment: PostComment) => PostComment | null): Post[] {
  return data.posts.map((post) =>
    post.id === postId
      ? {
          ...post,
          comments: post.comments.flatMap((comment) => {
            if (comment.id !== commentId) return [comment];
            const next = change(comment);
            return next ? [next] : [];
          })
        }
      : post
  );
}

/** A public reply under the comment, or a private reply that starts a chat with the commenter. */
export function replyToComment(data: SocialData, postId: string, commentId: string, text: string, isPrivate: boolean, now: Date): Change {
  const post = postById(data, postId);
  const comment = post?.comments.find((item) => item.id === commentId);
  const clean = cleanText(text, 400);
  if (!post || !comment || !clean) return { data };
  const error = commentError(data, post);
  if (error) return { data: { ...data, log: logged(data, post.channel, error, now, "error") }, error };
  const reply: CommentReply = { id: makeId("r"), text: clean, at: now.toISOString(), private: isPrivate, auto: false };
  const posts = updateComment(data, postId, commentId, (item) => ({ ...item, replies: [...item.replies, reply] }));
  const name = contactName(data, comment.contactId);
  const conversations = isPrivate
    ? withMessages(
        data,
        post.channel,
        comment.contactId,
        [{ id: makeId("m"), from: "team", text: clean, at: now.toISOString(), note: "Private reply to a comment" }],
        {
          status: "pending"
        }
      )
    : data.conversations;
  return {
    data: {
      ...data,
      posts,
      conversations,
      log: logged(data, post.channel, `${isPrivate ? "Private" : "Public"} reply to ${name}'s comment.`, now)
    },
    note: isPrivate ? `Sent to ${name} as a ${chatNames[post.channel]}.` : "Reply posted."
  };
}

export function toggleCommentHidden(data: SocialData, postId: string, commentId: string, now: Date): Change {
  const post = postById(data, postId);
  const comment = post?.comments.find((item) => item.id === commentId);
  if (!post || !comment) return { data };
  const error = commentError(data, post);
  if (error) return { data, error };
  return {
    data: {
      ...data,
      posts: updateComment(data, postId, commentId, (item) => ({ ...item, hidden: !item.hidden })),
      log: logged(data, post.channel, `${contactName(data, comment.contactId)}'s comment ${comment.hidden ? "shown" : "hidden"}.`, now)
    }
  };
}

export function deleteComment(data: SocialData, postId: string, commentId: string, now: Date): Change {
  const post = postById(data, postId);
  const comment = post?.comments.find((item) => item.id === commentId);
  if (!post || !comment) return { data };
  const error = commentError(data, post);
  if (error) return { data, error };
  return {
    data: {
      ...data,
      posts: updateComment(data, postId, commentId, () => null),
      log: logged(data, post.channel, `${contactName(data, comment.contactId)}'s comment deleted.`, now)
    }
  };
}

/** A customer comments on a post: the best matching comment rule replies publicly or privately. */
export function receiveComment(data: SocialData, postId: string, contactId: string, text: string, now: Date): RuleOutcome {
  const post = postById(data, postId);
  const clean = cleanText(text, 400);
  if (!post || !clean || !data.contacts.some((contact) => contact.id === contactId)) {
    return { data, rule: null, replied: false, away: false, conversationId: "", leadId: "" };
  }
  const comment: PostComment = { id: makeId("c"), contactId, text: clean, at: now.toISOString(), hidden: false, replies: [] };
  let leadId = "";
  let next: SocialData = {
    ...data,
    posts: data.posts.map((item) => (item.id === postId ? { ...item, comments: [...item.comments, comment] } : item))
  };
  const rule = findRule(next, post.channel, "comment", clean, postId);
  if (!rule) return { data: next, rule: null, replied: false, away: false, conversationId: "", leadId };
  if (rule.saveLead) {
    const lead = captureLead(next, { contactId, channel: post.channel, source: "keyword", sourceDetail: rule.name, need: clean }, now);
    next = lead.data;
    leadId = lead.leadId;
  }
  const replyText = fillTemplate(rule.reply, contactName(data, contactId));
  const error = commentError(next, post) || (replyText ? "" : "The rule has no reply text.");
  if (error) {
    return {
      data: { ...next, log: logged(next, post.channel, `Rule ${rule.name} couldn't reply. ${error}`, now, "error") },
      rule,
      replied: false,
      away: false,
      conversationId: "",
      leadId
    };
  }
  const later = new Date(now.getTime() + 1000).toISOString();
  const isPrivate = rule.action === "private";
  next = {
    ...next,
    posts: updateComment(next, postId, comment.id, (item) => ({
      ...item,
      replies: [...item.replies, { id: makeId("r"), text: replyText, at: later, private: isPrivate, auto: true }]
    })),
    conversations: isPrivate
      ? withMessages(
          next,
          post.channel,
          contactId,
          [{ id: makeId("m"), from: "auto", text: replyText, at: later, note: `Auto-reply: ${rule.name}. Private reply to a comment` }],
          {
            status: "pending"
          }
        )
      : next.conversations
  };
  return {
    data: { ...next, log: logged(next, post.channel, `Rule ${rule.name} replied to ${contactName(data, contactId)}'s comment.`, now) },
    rule,
    replied: true,
    away: false,
    conversationId: isPrivate ? (conversationFor(next, post.channel, contactId)?.id ?? "") : "",
    leadId
  };
}

/* ---------- Leads: trying each way they come in ---------- */

export const leadWays = {
  keyword: "Asks to book on WhatsApp",
  form: "Fills in the booking form",
  comment: "Comments on an Instagram post",
  link: "Opens a lead link",
  ad: "Taps an ad that opens WhatsApp"
} as const;
export type LeadWay = keyof typeof leadWays;

/** Plays one way a lead comes in, for a chosen customer, through the same steps as the rest of the sample. */
export function leadArrives(data: SocialData, way: LeadWay, contactId: string, now: Date): Change & { leadId: string } {
  const before = openLeadFor(data, contactId);
  const stop = (error: string) => ({ data, error, leadId: "" });
  let next = data;
  if (way === "form") {
    const flow = data.flows.find((item) => item.status === "published" && isLeadForm(item.category));
    if (!flow) return stop("Publish a booking form on the WhatsApp flows page first.");
    const session: FlowSession = {
      id: makeId("session"),
      flowId: flow.id,
      contactId,
      status: "sent",
      answers: {},
      createdAt: now.toISOString(),
      completedAt: ""
    };
    next = completeSession({ ...data, sessions: [session, ...data.sessions].slice(0, 40) }, session.id, now);
  } else if (way === "comment") {
    const post = data.posts.find((item) => item.channel === "instagram" && item.status === "published");
    if (!post) return stop("Post something on Instagram first.");
    next = receiveComment(data, post.id, contactId, "Is a slot available this week?", now).data;
  } else if (way === "link") {
    const link = data.leadLinks.find((item) => item.active);
    if (!link) return stop("Turn on a lead link in Lead settings first.");
    next = receiveCustomerMessage(data, "whatsapp", contactId, linkMessage(link), now).data;
  } else if (way === "ad") {
    next = receiveCustomerMessage(data, "whatsapp", contactId, "Hi, is this check-up still on?", now, "Monsoon check-up").data;
  } else {
    next = receiveCustomerMessage(data, "whatsapp", contactId, "Can I book a visit?", now).data;
  }
  const lead = openLeadFor(next, contactId);
  if (!lead || lead === before) {
    return { data: next, error: 'No active rule saved a lead. Tick "Save as a lead" in one on the Automation rules page.', leadId: "" };
  }
  const name = contactName(next, contactId);
  const who = memberName(next, lead.assignee);
  return {
    data: next,
    note: before
      ? `${name} already had an open lead, so it was updated.`
      : `${name} is a new lead${who ? `, assigned to ${who}` : ". Nobody has it yet"}.`,
    leadId: lead.id
  };
}

/** Marks the person in a chat as a lead. */
export function markChatAsLead(data: SocialData, conversationId: string, now: Date): Change {
  const conversation = data.conversations.find((item) => item.id === conversationId);
  if (!conversation) return { data };
  const { contactId, channel } = conversation;
  const need = lastCustomerMessage(conversation)?.text ?? "";
  const result = captureLead(data, { contactId, channel, source: "chat", sourceDetail: "Marked in chat", need }, now);
  return { data: result.data, note: `${contactName(data, contactId)} is on the Leads page now.` };
}

/* ---------- Posting ---------- */

export type PostInput = {
  caption: string;
  type: PostType;
  targets: PostChannel[];
  sendAt: string | null;
  draft?: boolean;
  /** Instagram usernames to invite, as typed. */
  collaborators?: string;
  paidPartnership?: boolean;
};

/** Instagram takes collaborators on photos, videos, reels and carousels, not stories. */
export const canCollab = (type: PostType) => type !== "text" && type !== "story";

/** What stops a post going to a channel, or "" when nothing does. */
export function postProblem(data: SocialData, channel: PostChannel, type: PostType) {
  if (!data.accounts[channel].connected) return `${channelNames[channel]} isn't connected.`;
  if (channel === "instagram" && type === "text") return "Instagram posts need a photo or video.";
  if (channel === "facebook" && (type === "reel" || type === "story")) return "This sample posts reels and stories to Instagram only.";
  if (channel === "facebook" && !data.accounts.facebook.permissions["Publish posts"]) {
    return 'Facebook refused: the "Publish posts" permission is missing.';
  }
  return "";
}

/** Makes one post per chosen account: published now, scheduled, saved as a draft, or failed with the reason. */
export function createPosts(data: SocialData, input: PostInput, now: Date): Change {
  const caption = cleanText(input.caption, 600);
  const targets = postChannels.filter((channel) => input.targets.includes(channel));
  if (!caption) return { data, error: "Write a caption first." };
  if (targets.length === 0) return { data, error: "Pick at least one account to post to." };
  const type = postTypes.includes(input.type) ? input.type : "text";
  const later = input.sendAt && new Date(input.sendAt).getTime() > now.getTime() ? new Date(input.sendAt).toISOString() : null;
  if (input.sendAt && !later && !input.draft) return { data, error: "Pick a time in the future, or post now." };
  const invited = canCollab(type) && targets.includes("instagram") ? readCollaborators(input.collaborators ?? "") : null;
  if (invited?.problem) return { data, error: invited.problem };
  const collab: Pick<Post, "collaborators" | "paidPartnership"> = invited?.names.length
    ? {
        collaborators: invited.names.map((username) => ({ username, answer: "waiting" })),
        paidPartnership: Boolean(input.paidPartnership)
      }
    : {};
  const group = makeId("group");
  const posts: Post[] = targets.map((channel) => {
    const problem = input.draft ? "" : postProblem(data, channel, type);
    const status: PostStatus = input.draft ? "draft" : problem ? "failed" : later ? "scheduled" : "published";
    const post: Post = {
      id: makeId("post"),
      channel,
      type,
      caption,
      status,
      at: later ?? now.toISOString(),
      reason: problem,
      group,
      comments: []
    };
    return channel === "instagram" ? { ...post, ...collab } : post;
  });
  const failed = posts.filter((post) => post.status === "failed");
  const done = input.draft
    ? "Saved as a draft."
    : later
      ? `Scheduled for ${posts.length - failed.length} ${posts.length - failed.length === 1 ? "account" : "accounts"}.`
      : `Posted to ${posts.length - failed.length} ${posts.length - failed.length === 1 ? "account" : "accounts"}.`;
  const live = posts.some((post) => post.collaborators && post.status === "published");
  const summary = live && invited ? `${done} ${atNames(invited.names)} invited.` : done;
  return {
    data: {
      ...data,
      posts: [...posts, ...data.posts].slice(0, 60),
      log: logged(
        data,
        "posting",
        `${summary}${failed.length ? ` Failed on ${failed.map((post) => channelNames[post.channel]).join(" and ")}.` : ""}`,
        now,
        failed.length ? "error" : "info"
      )
    },
    note: summary,
    ...(failed.length ? { error: failed.map((post) => `${channelNames[post.channel]}: ${post.reason}`).join(" ") } : {})
  };
}

/** Publishes a draft, scheduled or failed post now, if nothing stops it. */
export function publishPost(data: SocialData, postId: string, now: Date): Change {
  const post = postById(data, postId);
  if (!post || post.status === "published") return { data };
  const problem = postProblem(data, post.channel, post.type);
  const next: Post = problem
    ? { ...post, status: "failed", reason: problem }
    : { ...post, status: "published", at: now.toISOString(), reason: "" };
  return {
    data: {
      ...data,
      posts: data.posts.map((item) => (item.id === postId ? next : item)),
      log: logged(
        data,
        "posting",
        problem ? `Post failed on ${channelNames[post.channel]}: ${problem}` : `Posted to ${channelNames[post.channel]}.`,
        now,
        problem ? "error" : "info"
      )
    },
    ...(problem ? { error: problem } : { note: "Posted." })
  };
}

export function deletePost(data: SocialData, postId: string, now: Date): SocialData {
  const post = postById(data, postId);
  if (!post || post.status === "published") return data;
  return {
    ...data,
    posts: data.posts.filter((item) => item.id !== postId),
    log: logged(data, "posting", `${channelNames[post.channel]} post deleted.`, now)
  };
}

/* ---------- Brand collabs ---------- */

/** Answers an account that invited this one to its post. */
export function answerInvite(data: SocialData, inviteId: string, accept: boolean, now: Date): Change {
  const invite = data.collabInvites.find((item) => item.id === inviteId);
  if (invite?.answer !== "waiting") return { data };
  if (!data.accounts.instagram.connected) return { data, error: "Instagram isn't connected. Connect it in its settings first." };
  const text = accept ? `You're on @${invite.username}'s post now.` : `Declined @${invite.username}'s invite.`;
  return {
    data: {
      ...data,
      collabInvites: data.collabInvites.map((item) =>
        item.id === inviteId ? { ...item, answer: accept ? "accepted" : "declined" } : item
      ),
      log: logged(data, "instagram", text, now)
    },
    note: text
  };
}

/** An invited account answers. In this sample the visitor answers for them. */
export function collaboratorAnswers(data: SocialData, postId: string, username: string, accept: boolean, now: Date): SocialData {
  const post = postById(data, postId);
  if (post?.status !== "published" || !post.collaborators?.some((item) => item.username === username && item.answer === "waiting")) {
    return data;
  }
  const answer = accept ? "accepted" : "declined";
  return {
    ...data,
    posts: data.posts.map((item) =>
      item.id === postId
        ? { ...item, collaborators: item.collaborators?.map((one) => (one.username === username ? { ...one, answer } : one)) }
        : item
    ),
    log: logged(data, "instagram", `@${username} ${collabAnswers[answer]} the collab invite.`, now)
  };
}

/** Scheduled posts whose time has come are published, as the real scheduler would. */
export function publishDue(data: SocialData, now: Date): SocialData {
  const due = data.posts.filter((post) => post.status === "scheduled" && new Date(post.at).getTime() <= now.getTime());
  if (due.length === 0) return data;
  return due.reduce((current, post) => publishPost(current, post.id, new Date(post.at)).data, data);
}

/** Six weeks of dates (YYYY-MM-DD) starting on the Sunday on or before the 1st of the month. */
export function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const start = dateString(new Date(year, month, 1 - first.getDay()));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function postsOn(data: SocialData, date: string) {
  return data.posts
    .filter((post) => post.status !== "draft" && dateString(new Date(post.at)) === date)
    .sort((a, b) => a.at.localeCompare(b.at));
}

/* ---------- Accounts ---------- */

export function setConnected(data: SocialData, channel: PostChannel, connected: boolean, now: Date): SocialData {
  const accounts: Accounts =
    channel === "instagram"
      ? {
          ...data.accounts,
          instagram: {
            ...data.accounts.instagram,
            connected,
            expires: connected ? addDays(dateString(now), 60) : data.accounts.instagram.expires
          }
        }
      : { ...data.accounts, facebook: { ...data.accounts.facebook, connected } };
  return { ...data, accounts, log: logged(data, channel, `${channelNames[channel]} ${connected ? "connected" : "disconnected"}.`, now) };
}

/** Days until Instagram access needs renewing (negative once it has run out). */
export function daysLeft(expires: string, now: Date) {
  const [year = 1970, month = 1, day = 1] = expires.split("-").map(Number);
  const end = new Date(year, month - 1, day).getTime();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((end - start) / 86_400_000);
}

export function grantFacebookPermissions(data: SocialData, now: Date): SocialData {
  return {
    ...data,
    accounts: {
      ...data.accounts,
      facebook: { ...data.accounts.facebook, permissions: Object.fromEntries(facebookPermissions.map((permission) => [permission, true])) }
    },
    log: logged(data, "facebook", "Every Facebook permission granted.", now)
  };
}

export function missingPermissions(data: SocialData) {
  return facebookPermissions.filter((permission) => !data.accounts.facebook.permissions[permission]);
}

/* ---------- Admin: team and saved replies ---------- */

export function addMember(data: SocialData, name: string, now: Date): SocialData {
  const member: TeamMember = { id: makeId("member"), name: cleanText(name, 40) || `Team member ${data.team.length + 1}` };
  return { ...data, team: [...data.team, member].slice(0, 12), log: logged(data, "team", `${member.name} added to the team.`, now) };
}

export function removeMember(data: SocialData, memberId: string, now: Date): SocialData {
  const member = data.team.find((item) => item.id === memberId);
  if (!member) return data;
  return {
    ...data,
    team: data.team.filter((item) => item.id !== memberId),
    conversations: data.conversations.map((item) => (item.assignee === memberId ? { ...item, assignee: "" } : item)),
    leads: data.leads.map((item) => (item.assignee === memberId ? { ...item, assignee: "" } : item)),
    leadSettings: data.leadSettings.assignee === memberId ? { ...data.leadSettings, assign: "nobody", assignee: "" } : data.leadSettings,
    log: logged(data, "team", `${member.name} removed. Their chats and leads are unassigned.`, now)
  };
}

export function addSavedReply(data: SocialData, text: string, now: Date): SocialData {
  const clean = cleanText(text, 200);
  if (!clean || data.savedReplies.includes(clean)) return data;
  return { ...data, savedReplies: [...data.savedReplies, clean].slice(0, 10), log: logged(data, "team", "Saved reply added.", now) };
}

export function removeSavedReply(data: SocialData, index: number, now: Date): SocialData {
  if (!data.savedReplies[index]) return data;
  return {
    ...data,
    savedReplies: data.savedReplies.filter((_, item) => item !== index),
    log: logged(data, "team", "Saved reply removed.", now)
  };
}

/* ---------- Starting data ---------- */

function message(from: MessageFrom, text: string, at: string, note?: string): Message {
  return { id: makeId("m"), from, text, at, ...(note ? { note } : {}) };
}

export function defaultSocialData(now: Date): SocialData {
  const ago = (minutes: number) => minutesAgo(now, minutes);
  const ahead = (days: number, hour: number) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, 0);
    return date.toISOString();
  };
  const contacts: Contact[] = Array.from({ length: 10 }, (_, index) => ({
    id: `contact-${index + 1}`,
    name: `Customer ${index + 1}`,
    tag: contactTags[index % 2] ?? "AC service",
    optedOut: index === 8,
    optedIn: index < 4
  }));
  const templates: Template[] = [
    {
      id: "template-1",
      name: "visit_reminder",
      category: "utility",
      language: "English",
      body: "Hi {{1}}, a reminder that your visit is tomorrow. Reply YES to confirm or CHANGE to pick another time.",
      status: "approved",
      reason: ""
    },
    {
      id: "template-2",
      name: "booking_confirmed",
      category: "utility",
      language: "English",
      body: "Hi {{1}}, your visit is booked. The technician will call you before arriving.",
      status: "approved",
      reason: ""
    },
    {
      id: "template-3",
      name: "service_follow_up",
      category: "utility",
      language: "English",
      body: "Hi {{1}}, how did the visit go? Reply here if anything still needs fixing.",
      status: "approved",
      reason: ""
    },
    {
      id: "template-4",
      name: "sign_in_code",
      category: "authentication",
      language: "English",
      body: "Hi {{1}}, your sign-in code is 482913. It runs out in 10 minutes.",
      status: "approved",
      reason: ""
    },
    {
      id: "template-5",
      name: "summer_ac_check",
      category: "marketing",
      language: "English",
      body: "Hi {{1}}, summer is close. Book an AC check this week and skip the rush. Reply BOOK to pick a time.",
      status: "approved",
      reason: ""
    },
    {
      id: "template-6",
      name: "monsoon_repairs",
      category: "marketing",
      language: "English",
      body: "Hi {{1}}, get leaks and wiring checked before the monsoon. Reply BOOK to pick a time.",
      status: "waiting",
      reason: ""
    },
    {
      id: "template-7",
      name: "festive_offer",
      category: "marketing",
      language: "English",
      body: "Hi {{1}}, huge festive offer on everything!!! Reply now!!!",
      status: "rejected",
      reason: "Too vague. Say what the offer is and drop the extra exclamation marks."
    }
  ];
  const flows: Flow[] = [
    {
      id: "flow-1",
      name: "book_a_visit",
      category: "Appointment booking",
      status: "published",
      fields: ["Service needed", "Area", "Preferred day"],
      createdAt: ago(20_000)
    },
    {
      id: "flow-2",
      name: "callback_request",
      category: "Customer support",
      status: "draft",
      fields: ["Name", "Best time to call"],
      createdAt: ago(9000)
    },
    {
      id: "flow-3",
      name: "visit_feedback",
      category: "Customer support",
      status: "draft",
      fields: ["How was the visit?", "Anything to fix?"],
      createdAt: ago(4000)
    },
    {
      id: "flow-4",
      name: "old_booking_form",
      category: "Appointment booking",
      status: "retired",
      fields: ["Name", "Area"],
      createdAt: ago(60_000)
    }
  ];
  const rule = (
    input: Omit<Rule, "templateId" | "flowId" | "postId" | "match" | "saveLead"> &
      Partial<Pick<Rule, "templateId" | "flowId" | "postId" | "match" | "saveLead">>
  ): Rule => ({
    templateId: "",
    flowId: "",
    postId: "",
    match: "contains",
    saveLead: false,
    ...input
  });
  const rules: Rule[] = [
    rule({
      id: "rule-1",
      channel: "whatsapp",
      trigger: "message",
      name: "Booking",
      keywords: ["book", "booking", "visit"],
      priority: 5,
      action: "flow",
      flowId: "flow-1",
      reply: "",
      active: true,
      saveLead: true
    }),
    rule({
      id: "rule-2",
      channel: "whatsapp",
      trigger: "message",
      name: "Opening hours",
      keywords: ["hours", "open", "timing"],
      priority: 3,
      action: "text",
      reply: "We're open Monday to Saturday, 9 am to 7 pm.",
      active: true
    }),
    rule({
      id: "rule-3",
      channel: "whatsapp",
      trigger: "message",
      name: "AC not cooling",
      keywords: ["not cooling", "ac"],
      priority: 2,
      action: "text",
      reply: "Sorry about that, {{1}}. Share your area and a good time, and a technician will call you.",
      active: true,
      saveLead: true
    }),
    rule({
      id: "rule-4",
      channel: "whatsapp",
      trigger: "message",
      name: "Greeting",
      keywords: ["hi", "hello"],
      match: "exact",
      priority: 0,
      action: "text",
      reply: "Hi {{1}}, thanks for messaging. How can we help?",
      active: false
    }),
    rule({
      id: "rule-5",
      channel: "instagram",
      trigger: "comment",
      name: "Booking question",
      keywords: ["book", "slot", "available"],
      priority: 2,
      action: "private",
      reply: "Thanks {{1}}! We've sent you a message so you can book a visit.",
      active: true,
      saveLead: true
    }),
    rule({
      id: "rule-6",
      channel: "instagram",
      trigger: "comment",
      name: "Thanks on the reel",
      keywords: [],
      priority: 0,
      action: "public",
      reply: "Thanks for watching, {{1}}!",
      postId: "post-2",
      active: true
    }),
    rule({
      id: "rule-7",
      channel: "instagram",
      trigger: "message",
      name: "Opening hours",
      keywords: ["hours", "open"],
      priority: 1,
      action: "text",
      reply: "We're open Monday to Saturday, 9 am to 7 pm.",
      active: true
    }),
    rule({
      id: "rule-8",
      channel: "facebook",
      trigger: "comment",
      name: "Area question",
      keywords: ["area", "zone", "cover"],
      priority: 1,
      action: "private",
      reply: "Hi {{1}}, we've messaged you the areas we cover.",
      active: true,
      saveLead: true
    }),
    rule({
      id: "rule-9",
      channel: "facebook",
      trigger: "message",
      name: "Greeting",
      keywords: ["hi", "hello"],
      match: "exact",
      priority: 0,
      action: "text",
      reply: "Hi {{1}}, thanks for messaging. How can we help?",
      active: false
    })
  ];
  const conversations: Conversation[] = [
    {
      id: "chat-1",
      channel: "whatsapp",
      contactId: "contact-1",
      status: "open",
      assignee: "",
      unread: 1,
      messages: [
        message("customer", "Hi, my AC is not cooling", ago(22)),
        message(
          "auto",
          "Sorry about that, Customer 1. Share your area and a good time, and a technician will call you.",
          ago(22),
          "Auto-reply: AC not cooling"
        ),
        message("customer", "North zone, any time after 4 pm", ago(18))
      ]
    },
    {
      id: "chat-2",
      channel: "whatsapp",
      contactId: "contact-5",
      status: "open",
      assignee: "member-2",
      unread: 2,
      messages: [
        message("customer", "The geyser stopped working this morning.", ago(190)),
        message("customer", "Is anyone there?", ago(150))
      ]
    },
    {
      id: "chat-3",
      channel: "whatsapp",
      contactId: "contact-2",
      status: "pending",
      assignee: "member-1",
      unread: 0,
      messages: [
        message("customer", "Can I book a visit for Saturday?", ago(130)),
        message("auto", "Form sent: book_a_visit. Tap to fill it in.", ago(130), "Auto-reply: Booking. Flow book_a_visit"),
        message(
          "customer",
          "Form filled in: Service needed AC service, Area South zone, Preferred day Saturday.",
          ago(120),
          "Flow book_a_visit"
        ),
        message("team", "Thanks, Saturday works. The technician will call you before arriving.", ago(110))
      ]
    },
    {
      id: "chat-4",
      channel: "whatsapp",
      contactId: "contact-4",
      status: "open",
      assignee: "",
      unread: 0,
      messages: [
        message(
          "team",
          "Hi Customer 4, summer is close. Book an AC check this week and skip the rush. Reply BOOK to pick a time.",
          ago(8600),
          "Campaign Summer AC check"
        ),
        message("customer", "Interested. When can you come?", ago(45))
      ]
    },
    {
      id: "chat-5",
      channel: "whatsapp",
      contactId: "contact-3",
      status: "resolved",
      assignee: "member-1",
      unread: 0,
      messages: [message("customer", "Thanks, the tap is fixed.", ago(1900)), message("team", "Glad to help!", ago(1890))]
    },
    {
      id: "chat-6",
      channel: "instagram",
      contactId: "contact-6",
      status: "open",
      assignee: "",
      unread: 1,
      messages: [message("customer", "Do you service window ACs too?", ago(35))]
    },
    {
      id: "chat-7",
      channel: "instagram",
      contactId: "contact-7",
      status: "resolved",
      assignee: "member-1",
      unread: 0,
      messages: [
        message(
          "auto",
          "Thanks Customer 7! We've sent you a message so you can book a visit.",
          ago(2900),
          "Auto-reply: Booking question. Private reply to a comment"
        ),
        message("customer", "Booked for Friday, thanks.", ago(2800))
      ]
    },
    {
      id: "chat-8",
      channel: "instagram",
      contactId: "contact-10",
      status: "pending",
      assignee: "member-2",
      unread: 0,
      messages: [message("customer", "Can I send a photo of the leak?", ago(400)), message("team", "Yes please, send it here.", ago(380))]
    },
    {
      id: "chat-9",
      channel: "facebook",
      contactId: "contact-8",
      status: "open",
      assignee: "",
      unread: 1,
      messages: [message("customer", "Do you cover the East zone?", ago(70))]
    },
    {
      id: "chat-10",
      channel: "facebook",
      contactId: "contact-9",
      status: "resolved",
      assignee: "",
      unread: 0,
      messages: [
        message("customer", "Please stop sending me offers.", ago(5000)),
        message("team", "Done. You won't get offers from us again.", ago(4980))
      ]
    }
  ];
  const comment = (id: string, contactId: string, text: string, at: string, replies: CommentReply[] = [], hidden = false): PostComment => ({
    id,
    contactId,
    text,
    at,
    hidden,
    replies
  });
  const posts: Post[] = [
    {
      id: "post-1",
      channel: "instagram",
      type: "photo",
      caption: "Before and after: a split AC service in the North zone.",
      status: "published",
      at: ago(4300),
      reason: "",
      group: "group-1",
      comments: [
        comment("c-1", "contact-7", "Is a slot available this week?", ago(2950), [
          {
            id: "r-1",
            text: "Thanks Customer 7! We've sent you a message so you can book a visit.",
            at: ago(2949),
            private: true,
            auto: true
          }
        ]),
        comment("c-2", "contact-3", "Looks spotless!", ago(2000)),
        comment("c-3", "contact-6", "Do you do window ACs?", ago(50))
      ]
    },
    {
      id: "post-2",
      channel: "instagram",
      type: "reel",
      caption: "Five signs your AC needs a service.",
      status: "published",
      at: ago(1500),
      reason: "",
      group: "",
      comments: [
        comment("c-4", "contact-1", "Mine has all five", ago(900), [
          { id: "r-2", text: "Thanks for watching, Customer 1!", at: ago(899), private: false, auto: true }
        ]),
        comment("c-5", "contact-10", "Follow for follow", ago(600), [], true)
      ],
      collaborators: [
        { username: "sample_brand_1", answer: "accepted" },
        { username: "sample_brand_2", answer: "waiting" }
      ],
      paidPartnership: true
    },
    {
      id: "post-3",
      channel: "instagram",
      type: "carousel",
      caption: "Monsoon checklist for your home: roof, wiring, drains.",
      status: "scheduled",
      at: ahead(2, 11),
      reason: "",
      group: "",
      comments: []
    },
    {
      id: "post-4",
      channel: "instagram",
      type: "story",
      caption: "Weekend slots are open.",
      status: "draft",
      at: ago(300),
      reason: "",
      group: "",
      comments: []
    },
    {
      id: "post-5",
      channel: "facebook",
      type: "text",
      caption: "We now cover the East zone. Message us to book a visit.",
      status: "published",
      at: ago(4300),
      reason: "",
      group: "group-1",
      comments: [
        comment("c-6", "contact-8", "Do you cover the area near the station?", ago(80)),
        comment("c-7", "contact-2", "Great service last time.", ago(3000))
      ]
    },
    {
      id: "post-6",
      channel: "facebook",
      type: "photo",
      caption: "Geyser care tips for winter.",
      status: "scheduled",
      at: ahead(4, 10),
      reason: "",
      group: "",
      comments: []
    },
    {
      id: "post-7",
      channel: "facebook",
      type: "video",
      caption: "How we clean an AC filter.",
      status: "failed",
      at: ago(1000),
      reason: 'Facebook refused: the "Publish posts" permission is missing.',
      group: "",
      comments: []
    }
  ];
  const sessions: FlowSession[] = [
    {
      id: "session-1",
      flowId: "flow-1",
      contactId: "contact-2",
      status: "completed",
      answers: { "Service needed": "AC service", Area: "South zone", "Preferred day": "Saturday" },
      createdAt: ago(130),
      completedAt: ago(120)
    }
  ];
  const campaigns: Campaign[] = [
    {
      id: "campaign-1",
      name: "Summer AC check",
      templateId: "template-5",
      audience: "AC service",
      status: "completed",
      createdAt: ago(8700),
      sendAt: ago(8600),
      sent: 5,
      skipped: 0
    },
    {
      id: "campaign-2",
      name: "Visit reminders",
      templateId: "template-1",
      audience: "all",
      status: "completed",
      createdAt: ago(3000),
      sendAt: ago(2900),
      sent: 9,
      skipped: 1
    },
    {
      id: "campaign-3",
      name: "Monsoon repairs",
      templateId: "template-6",
      audience: "Home repairs",
      status: "draft",
      createdAt: ago(600),
      sendAt: ago(600),
      sent: 0,
      skipped: 0
    }
  ];
  return {
    version: 1,
    contacts,
    conversations,
    templates,
    campaigns,
    rules,
    flows,
    sessions,
    posts,
    collabInvites: [
      {
        id: "invite-1",
        username: "sample_brand_3",
        caption: "Getting a rented flat ready before the monsoon.",
        at: ago(240),
        answer: "waiting"
      },
      { id: "invite-2", username: "sample_brand_4", caption: "Small repairs you can plan ahead.", at: ago(8800), answer: "accepted" }
    ],
    ...defaultLeads(now, ago),
    accounts: {
      whatsapp: { connected: true, label: "Sample business number" },
      instagram: { connected: true, label: "Sample Instagram account", expires: addDays(dateString(now), 5) },
      facebook: {
        connected: true,
        label: "Sample Facebook Page",
        permissions: Object.fromEntries(facebookPermissions.map((permission) => [permission, permission !== "Publish posts"]))
      }
    },
    settings: {
      optInOnly: false,
      awayOn: true,
      awayText: "We're closed right now and will reply when we're back.",
      hours: weekDays.map((day) => ({ day, open: day !== "Sun", from: "09:00", to: "19:00" })),
      replyWithinMinutes: 60
    },
    team: [
      { id: "member-1", name: "Team member 1" },
      { id: "member-2", name: "Team member 2" }
    ],
    savedReplies: [
      "Thanks for messaging. A team member will reply shortly.",
      "Could you share your area and a good time to call?",
      "Your visit is booked. The technician will call before arriving."
    ],
    log: [
      { id: "log-3", at: ago(22), area: "whatsapp", level: "info", text: "Rule AC not cooling replied to Customer 1." },
      {
        id: "log-2",
        at: ago(1000),
        area: "posting",
        level: "error",
        text: 'Post failed on Facebook: Facebook refused: the "Publish posts" permission is missing.'
      },
      { id: "log-1", at: ago(2900), area: "whatsapp", level: "info", text: "Campaign Visit reminders sent to 9. Skipped 1." }
    ]
  };
}

/* ---------- Checking data read back from the browser ---------- */

const isString = (value: unknown): value is string => typeof value === "string";
const listOf = <T>(value: unknown, check: (item: unknown) => item is T): value is T[] => Array.isArray(value) && value.every(check);
const isChannel = (value: unknown): value is Channel => channels.includes(value as Channel);

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    isString(value.id) &&
    ["customer", "team", "auto"].includes(value.from as string) &&
    isString(value.text) &&
    isString(value.at)
  );
}

function isConversation(value: unknown): value is Conversation {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isChannel(value.channel) &&
    isString(value.contactId) &&
    conversationStatuses.includes(value.status as ConversationStatus) &&
    isString(value.assignee) &&
    typeof value.unread === "number" &&
    listOf(value.messages, isMessage)
  );
}

function isRule(value: unknown): value is Rule {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isChannel(value.channel) &&
    (value.trigger === "message" || value.trigger === "comment") &&
    isString(value.name) &&
    listOf(value.keywords, isString) &&
    (value.match === "contains" || value.match === "exact") &&
    typeof value.priority === "number" &&
    ["text", "template", "flow", "public", "private"].includes(value.action as string) &&
    isString(value.reply) &&
    isString(value.templateId) &&
    isString(value.flowId) &&
    isString(value.postId) &&
    typeof value.active === "boolean" &&
    typeof value.saveLead === "boolean"
  );
}

function isPost(value: unknown): value is Post {
  return (
    isRecord(value) &&
    isString(value.id) &&
    (value.channel === "instagram" || value.channel === "facebook") &&
    postTypes.includes(value.type as PostType) &&
    isString(value.caption) &&
    ["published", "scheduled", "draft", "failed"].includes(value.status as string) &&
    isString(value.at) &&
    isString(value.reason) &&
    isString(value.group) &&
    (value.collaborators === undefined || listOf(value.collaborators, isCollaborator)) &&
    listOf(
      value.comments,
      (comment): comment is PostComment =>
        isRecord(comment) &&
        isString(comment.id) &&
        isString(comment.contactId) &&
        isString(comment.text) &&
        isString(comment.at) &&
        typeof comment.hidden === "boolean" &&
        listOf(
          comment.replies,
          (reply): reply is CommentReply => isRecord(reply) && isString(reply.text) && typeof reply.private === "boolean"
        )
    )
  );
}

/** Checks data read back from the browser, so a damaged or old copy is replaced instead of breaking the page. */
export function isSocialData(value: unknown): value is SocialData {
  if (!isRecord(value) || value.version !== 1) return false;
  const { accounts, settings } = value;
  return (
    listOf(
      value.contacts,
      (contact): contact is Contact =>
        isRecord(contact) &&
        isString(contact.id) &&
        isString(contact.name) &&
        isString(contact.tag) &&
        typeof contact.optedOut === "boolean" &&
        typeof contact.optedIn === "boolean"
    ) &&
    listOf(value.conversations, isConversation) &&
    listOf(
      value.templates,
      (template): template is Template =>
        isRecord(template) &&
        isString(template.id) &&
        isString(template.name) &&
        templateCategories.includes(template.category as TemplateCategory) &&
        isString(template.body) &&
        ["approved", "waiting", "rejected"].includes(template.status as string) &&
        isString(template.reason)
    ) &&
    listOf(
      value.campaigns,
      (campaign): campaign is Campaign =>
        isRecord(campaign) &&
        isString(campaign.id) &&
        isString(campaign.name) &&
        isString(campaign.templateId) &&
        isString(campaign.audience) &&
        ["completed", "scheduled", "draft"].includes(campaign.status as string) &&
        typeof campaign.sent === "number" &&
        typeof campaign.skipped === "number"
    ) &&
    listOf(value.rules, isRule) &&
    listOf(
      value.flows,
      (flow): flow is Flow =>
        isRecord(flow) &&
        isString(flow.id) &&
        isString(flow.name) &&
        isString(flow.category) &&
        ["draft", "published", "retired"].includes(flow.status as string) &&
        listOf(flow.fields, isString)
    ) &&
    listOf(
      value.sessions,
      (session): session is FlowSession =>
        isRecord(session) &&
        isString(session.id) &&
        isString(session.flowId) &&
        isString(session.contactId) &&
        (session.status === "sent" || session.status === "completed") &&
        isRecord(session.answers)
    ) &&
    listOf(value.posts, isPost) &&
    listOf(value.collabInvites, isCollabInvite) &&
    listOf(value.leads, isLead) &&
    listOf(value.leadLinks, isLeadLink) &&
    isLeadSettings(value.leadSettings) &&
    isRecord(accounts) &&
    isRecord(accounts.whatsapp) &&
    typeof accounts.whatsapp.connected === "boolean" &&
    isRecord(accounts.instagram) &&
    typeof accounts.instagram.connected === "boolean" &&
    isString(accounts.instagram.expires) &&
    isRecord(accounts.facebook) &&
    typeof accounts.facebook.connected === "boolean" &&
    isRecord(accounts.facebook.permissions) &&
    isRecord(settings) &&
    typeof settings.optInOnly === "boolean" &&
    typeof settings.awayOn === "boolean" &&
    isString(settings.awayText) &&
    typeof settings.replyWithinMinutes === "number" &&
    listOf(
      settings.hours,
      (day): day is OpeningDay => isRecord(day) && typeof day.open === "boolean" && isString(day.from) && isString(day.to)
    ) &&
    settings.hours.length === 7 &&
    listOf(value.team, (member): member is TeamMember => isRecord(member) && isString(member.id) && isString(member.name)) &&
    listOf(value.savedReplies, isString) &&
    listOf(value.log, (entry): entry is LogEntry => isRecord(entry) && isString(entry.id) && isString(entry.at) && isString(entry.text))
  );
}
