import { addDays, clampWhole, cleanText, dateString, isRecord, makeId } from "@/lib/samples/common";
import type { Channel, LogEntry, SocialData } from "@/lib/samples/social";

/**
 * Leads in the SyncNine sample, by the same rules as the SyncNine app: people who ask about something become leads,
 * each person has one open lead, and a repeat enquiry updates it. Pure functions, like the rest of the sample.
 */

export const leadStages = ["new", "contacted", "booked", "won", "lost"] as const;
export type LeadStage = (typeof leadStages)[number];
export const isOpenStage = (stage: LeadStage) => stage !== "won" && stage !== "lost";
export const defaultStageNames: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  won: "Won",
  lost: "Lost"
};

export const leadSources = ["form", "keyword", "link", "ad", "chat", "manual"] as const;
export type LeadSource = (typeof leadSources)[number];
export const leadSourceNames: Record<LeadSource, string> = {
  form: "WhatsApp form",
  keyword: "Keyword",
  link: "Lead link",
  ad: "Ad",
  chat: "Marked in chat",
  manual: "Added by hand"
};
/** How someone added by hand got in touch. */
export const manualSources = ["Phone call", "Walk-in", "Referral", "Other"] as const;

export type LeadEvent = { id: string; at: string; text: string };
export type Lead = {
  id: string;
  /** "" for someone added by hand. */
  contactId: string;
  /** Used when there's no contact. */
  name: string;
  channel: Channel | "";
  source: LeadSource;
  /** The form, rule, link or ad it came from, or how they got in touch. */
  sourceDetail: string;
  need: string;
  answers: Record<string, string>;
  stage: LeadStage;
  lostReason: string;
  /** A team member's id, or "" when nobody has it. */
  assignee: string;
  /** YYYY-MM-DD, or "" for none. */
  followUpOn: string;
  followUpNote: string;
  enquiries: number;
  createdAt: string;
  lastEnquiryAt: string;
  closedAt: string;
  /** Newest first. */
  history: LeadEvent[];
};

/** A link that opens WhatsApp with a ready message. The code in the message says which link worked. */
export type LeadLink = { id: string; name: string; code: string; message: string; active: boolean };

export type LeadAssign = "nobody" | "person" | "turns";
export type LeadSettings = {
  stageNames: Record<LeadStage, string>;
  assign: LeadAssign;
  assignee: string;
  lastAssignee: string;
  /** Days until a new lead's follow-up, or null for no date. */
  followUpDays: number | null;
};

export type LeadChange = { data: SocialData; error?: string; note?: string };

const mostLeads = 80;

function noted(data: SocialData, text: string, now: Date): LogEntry[] {
  return [{ id: makeId("log"), at: now.toISOString(), area: "leads" as const, level: "info" as const, text }, ...data.log].slice(0, 80);
}

const happened = (text: string, now: Date): LeadEvent => ({ id: makeId("event"), at: now.toISOString(), text });

export function leadName(data: SocialData, lead: Lead) {
  return data.contacts.find((contact) => contact.id === lead.contactId)?.name || lead.name || "No name";
}

export const leadById = (data: SocialData, leadId: string) => data.leads.find((lead) => lead.id === leadId) ?? null;

/** The one open lead a contact can have. */
export const openLeadFor = (data: SocialData, contactId: string) =>
  contactId ? (data.leads.find((lead) => lead.contactId === contactId && isOpenStage(lead.stage)) ?? null) : null;

/** "WhatsApp, Booking". */
export function leadOrigin(lead: Lead, channelNames: Record<Channel, string>) {
  return [lead.channel ? channelNames[lead.channel] : "", lead.sourceDetail || leadSourceNames[lead.source]].filter(Boolean).join(", ");
}

/** The stage a lead usually moves to next, or null at the end. */
export function nextLeadStage(stage: LeadStage): LeadStage | null {
  if (stage === "new") return "contacted";
  if (stage === "contacted") return "booked";
  return stage === "booked" ? "won" : null;
}

/* ---------- Adding leads ---------- */

export type LeadInput = {
  contactId?: string;
  name?: string;
  channel?: Channel | "";
  source: LeadSource;
  sourceDetail?: string;
  need?: string;
  answers?: Record<string, string>;
  /** Leave out to follow Lead settings. */
  assignee?: string;
  followUpOn?: string;
};

/** Who a new lead goes to: whoever already handles the person's chat, or as Lead settings say. */
function whoGets(data: SocialData, contactId: string) {
  const handler = contactId ? data.conversations.find((item) => item.contactId === contactId && item.assignee)?.assignee : "";
  const { assign, assignee, lastAssignee } = data.leadSettings;
  if (handler) return { assignee: handler, lastAssignee };
  if (assign === "person") return { assignee: data.team.some((member) => member.id === assignee) ? assignee : "", lastAssignee };
  if (assign === "turns" && data.team.length > 0) {
    const last = data.team.findIndex((member) => member.id === lastAssignee);
    const next = data.team[(last + 1) % data.team.length]?.id ?? "";
    return { assignee: next, lastAssignee: next };
  }
  return { assignee: "", lastAssignee };
}

/** Adds a lead, or updates the open one this person already has. */
export function captureLead(data: SocialData, input: LeadInput, now: Date): { data: SocialData; leadId: string; created: boolean } {
  const contactId = input.contactId ?? "";
  const need = cleanText(input.need, 300);
  const detail = cleanText(input.sourceDetail, 60);
  const answers = input.answers ?? {};
  const days = data.leadSettings.followUpDays;
  const followUpOn = input.followUpOn || (days === null ? "" : addDays(dateString(now), days));
  const open = openLeadFor(data, contactId);
  if (open) {
    // Marking a chat that already has an open lead changes nothing.
    if (input.source === "chat") return { data, leadId: open.id, created: false };
    // A second message within 10 minutes is the same enquiry, not a new one.
    const again =
      now.getTime() - new Date(open.lastEnquiryAt).getTime() > 10 * 60_000 || input.source === "form" || input.source === "manual";
    const next: Lead = {
      ...open,
      need: need || open.need,
      answers: Object.keys(answers).length ? answers : open.answers,
      enquiries: open.enquiries + (again ? 1 : 0),
      lastEnquiryAt: now.toISOString(),
      // They're asking now, so a follow-up planned for later moves closer. An overdue one stays overdue.
      followUpOn: [open.followUpOn, followUpOn].filter(Boolean).sort()[0] ?? "",
      history: again ? [happened(`Asked again. ${[detail, need].filter(Boolean).join(": ")}`, now), ...open.history] : open.history
    };
    return { data: replaceLead(data, next), leadId: open.id, created: false };
  }
  const given = input.assignee !== undefined;
  const who = given ? { assignee: input.assignee ?? "", lastAssignee: data.leadSettings.lastAssignee } : whoGets(data, contactId);
  const lead: Lead = {
    id: makeId("lead"),
    contactId,
    name: cleanText(input.name, 60),
    channel: input.channel ?? "",
    source: input.source,
    sourceDetail: detail,
    need,
    answers,
    stage: "new",
    lostReason: "",
    assignee: who.assignee,
    followUpOn,
    followUpNote: "",
    enquiries: 1,
    createdAt: now.toISOString(),
    lastEnquiryAt: now.toISOString(),
    closedAt: "",
    history: [happened(`Came in: ${detail || leadSourceNames[input.source]}`, now)]
  };
  const added = {
    ...data,
    leads: [lead, ...data.leads].slice(0, mostLeads),
    leadSettings: { ...data.leadSettings, lastAssignee: who.lastAssignee }
  };
  return {
    data: { ...added, log: noted(data, `New lead: ${leadName(added, lead)}, ${detail || leadSourceNames[input.source]}.`, now) },
    leadId: lead.id,
    created: true
  };
}

export type ManualLeadInput = { name: string; need: string; how: string; assignee?: string; followUpOn: string };

/** Someone who called, walked in or was sent by a friend. */
export function addLeadByHand(data: SocialData, input: ManualLeadInput, now: Date): LeadChange {
  const name = cleanText(input.name, 60);
  if (!name) return { data, error: "Write their name first." };
  const result = captureLead(
    data,
    {
      name,
      source: "manual",
      sourceDetail: manualSources.includes(input.how as (typeof manualSources)[number]) ? input.how : "Other",
      need: input.need,
      assignee: input.assignee,
      followUpOn: isDay(input.followUpOn) ? input.followUpOn : ""
    },
    now
  );
  return { data: result.data, note: `${name} added.` };
}

/* ---------- Working on a lead ---------- */

const replaceLead = (data: SocialData, lead: Lead): SocialData => ({
  ...data,
  leads: data.leads.map((item) => (item.id === lead.id ? { ...lead, history: lead.history.slice(0, 40) } : item))
});

/** Won and lost leads need no follow-up, and a lost one keeps the reason. */
export function moveLead(data: SocialData, leadId: string, stage: LeadStage, reason: string, now: Date): LeadChange {
  const lead = leadById(data, leadId);
  if (!lead) return { data };
  const why = stage === "lost" ? cleanText(reason, 120) : "";
  if (lead.stage === stage && lead.lostReason === why) return { data };
  if (stage === "lost" && !why) return { data, error: "Say why it was lost." };
  const other = isOpenStage(stage) && !isOpenStage(lead.stage) ? openLeadFor(data, lead.contactId) : null;
  if (other) return { data, error: `${leadName(data, lead)} already has another open lead.` };
  const name = data.leadSettings.stageNames[stage];
  const closed = !isOpenStage(stage);
  const next: Lead = {
    ...lead,
    stage,
    lostReason: why,
    followUpOn: closed ? "" : lead.followUpOn,
    followUpNote: closed ? "" : lead.followUpNote,
    closedAt: closed ? now.toISOString() : "",
    history: [happened(`Moved to ${name}${why ? `: ${why}` : ""}`, now), ...lead.history]
  };
  return {
    data: { ...replaceLead(data, next), log: noted(data, `${leadName(data, lead)} moved to ${name}.`, now) },
    note: `${leadName(data, lead)} moved to ${name}.`
  };
}

export function assignLead(data: SocialData, leadId: string, memberId: string, now: Date): SocialData {
  const lead = leadById(data, leadId);
  if (!lead || lead.assignee === memberId) return data;
  const who = data.team.find((member) => member.id === memberId)?.name ?? "nobody";
  return replaceLead(data, { ...lead, assignee: memberId, history: [happened(`Assigned to ${who}`, now), ...lead.history] });
}

/** Sets the follow-up date, or clears it with "". */
export function setFollowUp(data: SocialData, leadId: string, date: string, note: string, now: Date): LeadChange {
  const lead = leadById(data, leadId);
  if (!lead) return { data };
  if (date && !isDay(date)) return { data, error: "Check the follow-up date." };
  if (date && !isOpenStage(lead.stage)) return { data, error: "Only open leads have a follow-up. Move the lead back first." };
  const about = date ? cleanText(note, 120) : "";
  const text = date ? `Follow-up set for ${dayLabel(date)}${about ? `: ${about}` : ""}` : "Follow-up done";
  return {
    data: replaceLead(data, { ...lead, followUpOn: date, followUpNote: about, history: [happened(text, now), ...lead.history] }),
    note: date ? `Follow up with ${leadName(data, lead)} on ${dayLabel(date)}.` : `Follow-up with ${leadName(data, lead)} done.`
  };
}

export function addLeadNote(data: SocialData, leadId: string, text: string, now: Date): SocialData {
  const lead = leadById(data, leadId);
  const clean = cleanText(text, 400);
  if (!lead || !clean) return data;
  return replaceLead(data, { ...lead, history: [happened(`Note: ${clean}`, now), ...lead.history] });
}

export function deleteLead(data: SocialData, leadId: string, now: Date): SocialData {
  const lead = leadById(data, leadId);
  if (!lead) return data;
  return {
    ...data,
    leads: data.leads.filter((item) => item.id !== leadId),
    log: noted(data, `${leadName(data, lead)} deleted from leads.`, now)
  };
}

/* ---------- Dates, counts and filters ---------- */

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;

/** "29 Dec" for a YYYY-MM-DD date. */
export function dayLabel(date: string) {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export type FollowUpState = "none" | "overdue" | "today" | "upcoming";

export function followUpState(date: string, today: string): FollowUpState {
  if (!date) return "none";
  return date < today ? "overdue" : date === today ? "today" : "upcoming";
}

/** New since Monday, follow-ups due by today, and won since the 1st. */
export function leadCounts(data: SocialData, now: Date) {
  const today = dateString(now);
  const monday = addDays(today, -((now.getDay() + 6) % 7));
  const on = (iso: string) => dateString(new Date(iso));
  return {
    newThisWeek: data.leads.filter((lead) => on(lead.createdAt) >= monday).length,
    due: data.leads.filter((lead) => lead.followUpOn && lead.followUpOn <= today).length,
    wonThisMonth: data.leads.filter((lead) => lead.stage === "won" && on(lead.closedAt) >= `${today.slice(0, 8)}01`).length
  };
}

export type LeadFilter = { search: string; stage: LeadStage | ""; source: LeadSource | ""; person: string };

/** `person` is a team member's id, "nobody", or "" for everyone. */
export function findLeads(data: SocialData, filter: LeadFilter) {
  const query = filter.search.trim().toLowerCase();
  return data.leads
    .filter((lead) => !filter.stage || lead.stage === filter.stage)
    .filter((lead) => !filter.source || lead.source === filter.source)
    .filter((lead) => !filter.person || lead.assignee === (filter.person === "nobody" ? "" : filter.person))
    .filter((lead) => !query || `${leadName(data, lead)} ${lead.need} ${lead.sourceDetail}`.toLowerCase().includes(query))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** "Service needed: AC service, Area: South zone". */
export const answerSummary = (answers: Record<string, string>) =>
  Object.entries(answers)
    .map(([label, value]) => `${label}: ${value}`)
    .join(", ");

/** One spreadsheet cell, quoted, with formulas neutralised (a leading = + - @ gets a ' in front). */
const cell = (value: string | number) => {
  const text = String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

/** Every lead as a spreadsheet, newest first. */
export function leadsCsv(data: SocialData, channelNames: Record<Channel, string>) {
  const heads = ["Name", "Channel", "Source", "Source detail", "What they want", "Form answers", "Stage", "Lost because", "Assigned to"];
  const rows = findLeads(data, { search: "", stage: "", source: "", person: "" }).map((lead) => [
    leadName(data, lead),
    lead.channel ? channelNames[lead.channel] : "",
    leadSourceNames[lead.source],
    lead.sourceDetail,
    lead.need,
    answerSummary(lead.answers),
    data.leadSettings.stageNames[lead.stage],
    lead.lostReason,
    data.team.find((member) => member.id === lead.assignee)?.name ?? "",
    lead.followUpOn,
    lead.enquiries,
    lead.createdAt
  ]);
  return `${[[...heads, "Follow-up date", "Times asked", "Came in"], ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/* ---------- Lead links ---------- */

// No 0, O, 1, I or L: people type these from posters.
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const newLinkCode = () => Array.from({ length: 5 }, () => codeLetters[Math.floor(Math.random() * codeLetters.length)]).join("");

/** The ready message, ending in the code SyncNine looks for when the customer sends it. */
export const linkMessage = (link: Pick<LeadLink, "message" | "code">) => `${link.message} (Ref ${link.code})`;

/** With no number, WhatsApp asks who to send the ready message to. A real copy puts the business's number in. */
export const linkUrl = (link: Pick<LeadLink, "message" | "code">) => `https://wa.me/?text=${encodeURIComponent(linkMessage(link))}`;

/** The active link whose code is in a message, if any. */
export function linkIn(data: SocialData, text: string) {
  const code = (/\bref[\s:.#-]{1,3}([a-z0-9]{4,8})\b/i.exec(text)?.[1] ?? "").toUpperCase();
  return code ? (data.leadLinks.find((link) => link.active && link.code === code) ?? null) : null;
}

/** What the customer wrote besides the link's code. */
export const withoutLinkCode = (text: string) => cleanText(text.replace(/\(?\bref[\s:.#-]{1,3}[a-z0-9]{4,8}\b\)?/i, " "), 300);

export function addLeadLink(data: SocialData, input: { name: string; message: string }, now: Date): LeadChange {
  const name = cleanText(input.name, 40);
  const message = cleanText(input.message, 200);
  if (!name || !message) return { data, error: "Write where the link goes and its message." };
  let code = newLinkCode();
  while (data.leadLinks.some((link) => link.code === code)) code = newLinkCode();
  const link: LeadLink = { id: makeId("link"), name, code, message, active: true };
  return {
    data: { ...data, leadLinks: [link, ...data.leadLinks].slice(0, 12), log: noted(data, `Lead link ${name} made.`, now) },
    note: `${name} is ready.`
  };
}

export const toggleLeadLink = (data: SocialData, linkId: string): SocialData => ({
  ...data,
  leadLinks: data.leadLinks.map((link) => (link.id === linkId ? { ...link, active: !link.active } : link))
});

export const deleteLeadLink = (data: SocialData, linkId: string): SocialData => ({
  ...data,
  leadLinks: data.leadLinks.filter((link) => link.id !== linkId)
});

/* ---------- Settings ---------- */

export function saveLeadSettings(data: SocialData, input: Omit<LeadSettings, "lastAssignee">, now: Date): LeadChange {
  if (input.assign === "person" && !data.team.some((member) => member.id === input.assignee)) {
    return { data, error: "Choose who gets new leads." };
  }
  const stageNames = Object.fromEntries(
    leadStages.map((stage) => [stage, cleanText(input.stageNames[stage], 24) || defaultStageNames[stage]])
  ) as Record<LeadStage, string>;
  return {
    data: {
      ...data,
      leadSettings: {
        ...data.leadSettings,
        stageNames,
        assign: input.assign,
        assignee: input.assign === "person" ? input.assignee : "",
        followUpDays: input.followUpDays === null ? null : clampWhole(input.followUpDays, 0, 60, 1)
      },
      log: noted(data, "Lead settings saved.", now)
    },
    note: "Saved."
  };
}

/* ---------- Checking data read back from the browser ---------- */

const isString = (value: unknown): value is string => typeof value === "string";
const allStrings = (value: unknown) => isRecord(value) && Object.values(value).every(isString);

export function isLead(value: unknown): value is Lead {
  return (
    isRecord(value) &&
    [value.id, value.contactId, value.name, value.sourceDetail, value.need, value.lostReason, value.assignee].every(isString) &&
    [value.followUpOn, value.followUpNote, value.createdAt, value.lastEnquiryAt, value.closedAt].every(isString) &&
    ["", "whatsapp", "instagram", "facebook"].includes(value.channel as string) &&
    leadSources.includes(value.source as LeadSource) &&
    leadStages.includes(value.stage as LeadStage) &&
    typeof value.enquiries === "number" &&
    allStrings(value.answers) &&
    Array.isArray(value.history) &&
    value.history.every((event) => isRecord(event) && isString(event.id) && isString(event.at) && isString(event.text))
  );
}

export function isLeadLink(value: unknown): value is LeadLink {
  return isRecord(value) && [value.id, value.name, value.code, value.message].every(isString) && typeof value.active === "boolean";
}

export function isLeadSettings(value: unknown): value is LeadSettings {
  return (
    isRecord(value) &&
    isRecord(value.stageNames) &&
    leadStages.every((stage) => isString((value.stageNames as Record<string, unknown>)[stage])) &&
    ["nobody", "person", "turns"].includes(value.assign as string) &&
    isString(value.assignee) &&
    isString(value.lastAssignee) &&
    (value.followUpDays === null || typeof value.followUpDays === "number")
  );
}

/* ---------- Starting data ---------- */

/** Leads that match the sample's starting chats, one in every stage. */
export function defaultLeads(now: Date, ago: (minutes: number) => string): Pick<SocialData, "leads" | "leadLinks" | "leadSettings"> {
  const today = dateString(now);
  const lead = (input: Partial<Lead> & Pick<Lead, "id" | "source" | "sourceDetail" | "need">, minutes: number): Lead => ({
    contactId: "",
    name: "",
    channel: "",
    answers: {},
    stage: "new",
    lostReason: "",
    assignee: "",
    followUpOn: "",
    followUpNote: "",
    enquiries: 1,
    createdAt: ago(minutes),
    lastEnquiryAt: ago(minutes),
    closedAt: "",
    history: [{ id: `${input.id}-came-in`, at: ago(minutes), text: `Came in: ${input.sourceDetail}` }],
    ...input
  });
  return {
    leads: [
      lead(
        {
          id: "lead-1",
          contactId: "contact-1",
          channel: "whatsapp",
          source: "keyword",
          sourceDetail: "AC not cooling",
          need: "Hi, my AC is not cooling",
          followUpOn: addDays(today, 1)
        },
        22
      ),
      lead(
        {
          id: "lead-2",
          contactId: "contact-4",
          channel: "whatsapp",
          source: "chat",
          sourceDetail: "Marked in chat",
          need: "Interested. When can you come?",
          followUpOn: today
        },
        45
      ),
      lead(
        {
          id: "lead-3",
          contactId: "contact-5",
          channel: "whatsapp",
          source: "ad",
          sourceDetail: "Geyser check-up",
          need: "The geyser stopped working this morning.",
          assignee: "member-2",
          followUpOn: today
        },
        190
      ),
      lead(
        {
          id: "lead-4",
          name: "Lead 004",
          source: "manual",
          sourceDetail: "Phone call",
          need: "Wiring check for a shop in the Central zone",
          stage: "contacted",
          assignee: "member-2",
          followUpOn: addDays(today, -1),
          followUpNote: "Confirm the time"
        },
        2700
      ),
      lead(
        {
          id: "lead-5",
          contactId: "contact-8",
          channel: "facebook",
          source: "keyword",
          sourceDetail: "Area question",
          need: "Do you cover the area near the station?",
          stage: "contacted",
          assignee: "member-1",
          followUpOn: addDays(today, 3)
        },
        80
      ),
      lead(
        {
          id: "lead-6",
          contactId: "contact-2",
          channel: "whatsapp",
          source: "form",
          sourceDetail: "book_a_visit",
          need: "Service needed: AC service, Area: South zone, Preferred day: Saturday",
          answers: { "Service needed": "AC service", Area: "South zone", "Preferred day": "Saturday" },
          stage: "booked",
          assignee: "member-1",
          followUpOn: addDays(today, 2)
        },
        120
      ),
      lead(
        {
          id: "lead-7",
          contactId: "contact-3",
          channel: "whatsapp",
          source: "link",
          sourceDetail: "Shop poster",
          need: "Hi, I'd like a visit for a leaking tap.",
          stage: "won",
          assignee: "member-1",
          closedAt: ago(1890)
        },
        4300
      ),
      lead(
        {
          id: "lead-8",
          contactId: "contact-10",
          channel: "instagram",
          source: "chat",
          sourceDetail: "Marked in chat",
          need: "Can I send a photo of the leak?",
          stage: "lost",
          lostReason: "Fixed it themselves",
          assignee: "member-2",
          closedAt: ago(300)
        },
        400
      )
    ],
    leadLinks: [
      { id: "link-1", name: "Instagram bio", code: "K7P2M", message: "Hi, I'd like to book a visit.", active: true },
      { id: "link-2", name: "Shop poster", code: "Q2W3E", message: "Hi, I saw your poster.", active: true }
    ],
    leadSettings: {
      stageNames: { ...defaultStageNames },
      assign: "turns",
      assignee: "",
      lastAssignee: "member-2",
      followUpDays: 1
    }
  };
}
