import { addDays, clampWhole, cleanText, dateString, isRecord, makeId, minutesAgo } from "@/lib/samples/common";

/**
 * The lead pipeline sample: leads on a board from New to Won or Lost, each with a follow-up reminder.
 * The enquiry workflow sample adds its leads here too, so both samples share this data.
 */

export const stageIds = ["new", "contacted", "visit", "won", "lost"] as const;
export type StageId = (typeof stageIds)[number];

/** The stages a lead moves through in order. Lost sits apart: any open lead can be marked lost. */
const flow: StageId[] = ["new", "contacted", "visit", "won"];

export type FollowUp = { due: string; note: string; done: boolean };
export type Lead = {
  id: string;
  number: number;
  name: string;
  need: string;
  area: string;
  source: string;
  stage: StageId;
  /** A team member's id, or "" when nobody is assigned. */
  assignee: string;
  followUp: FollowUp | null;
  createdAt: string;
};
export type TeamMember = { id: string; name: string; role: string };
export type ActivityItem = { id: string; at: string; text: string };
export type CrmSettings = { stageNames: Record<StageId, string>; sources: string[]; reminderDays: number };
export type CrmData = {
  version: 1;
  leads: Lead[];
  team: TeamMember[];
  activity: ActivityItem[];
  settings: CrmSettings;
  nextNumber: number;
};

export const defaultStageNames: Record<StageId, string> = {
  new: "New",
  contacted: "Contacted",
  visit: "Visit booked",
  won: "Won",
  lost: "Lost"
};

export function leadLabel(number: number) {
  return `Lead ${String(number).padStart(3, "0")}`;
}

export function isOpen(lead: Lead) {
  return lead.stage !== "won" && lead.stage !== "lost";
}

export function nextStage(stage: StageId): StageId | null {
  const index = flow.indexOf(stage);
  return index >= 0 && index < flow.length - 1 ? (flow[index + 1] ?? null) : null;
}

export function previousStage(stage: StageId): StageId | null {
  if (stage === "lost") return "new";
  const index = flow.indexOf(stage);
  return index > 0 ? (flow[index - 1] ?? null) : null;
}

export type FollowUpStatus = "overdue" | "today" | "upcoming" | "done" | "none";

export function followUpStatus(lead: Lead, today: string): FollowUpStatus {
  if (!lead.followUp) return "none";
  if (lead.followUp.done) return "done";
  if (!isOpen(lead)) return "none";
  if (lead.followUp.due < today) return "overdue";
  if (lead.followUp.due === today) return "today";
  return "upcoming";
}

/** Open follow-ups, overdue first, then due today, then upcoming, each by date. */
export function pendingFollowUps(data: CrmData, today: string) {
  const order: Record<FollowUpStatus, number> = { overdue: 0, today: 1, upcoming: 2, done: 3, none: 4 };
  return data.leads
    .map((lead) => ({ lead, status: followUpStatus(lead, today) }))
    .filter((item) => item.status === "overdue" || item.status === "today" || item.status === "upcoming")
    .sort((a, b) => order[a.status] - order[b.status] || (a.lead.followUp?.due ?? "").localeCompare(b.lead.followUp?.due ?? ""));
}

function logged(data: CrmData, text: string, now: Date): ActivityItem[] {
  return [{ id: makeId("a"), at: now.toISOString(), text }, ...data.activity].slice(0, 60);
}

export type NewLead = {
  name: string;
  need: string;
  area: string;
  source: string;
  assignee?: string;
  followUpDays?: number;
  followUpNote?: string;
};

/** Adds a lead in the first stage, with a follow-up after the default number of days unless one is given. */
export function addLead(data: CrmData, input: NewLead, now: Date, by = "Added on the board"): { data: CrmData; lead: Lead } {
  const number = data.nextNumber;
  const days = input.followUpDays ?? data.settings.reminderDays;
  const lead: Lead = {
    id: makeId("lead"),
    number,
    name: cleanText(input.name, 60) || `Customer ${number}`,
    need: cleanText(input.need, 80) || "Not given",
    area: cleanText(input.area, 40) || "Not given",
    source: cleanText(input.source, 40) || data.settings.sources[0] || "Website form",
    stage: "new",
    assignee: input.assignee ?? "",
    followUp: { due: addDays(dateString(now), days), note: cleanText(input.followUpNote, 120) || "First call", done: false },
    createdAt: now.toISOString()
  };
  return {
    lead,
    data: {
      ...data,
      nextNumber: number + 1,
      leads: [lead, ...data.leads],
      activity: logged(data, `${leadLabel(number)} (${lead.name}) added from ${lead.source}. ${by}.`, now)
    }
  };
}

/** Moves a lead to another stage. Moving it on sets a new follow-up; closing it clears the open one. */
export function moveLead(data: CrmData, leadId: string, stage: StageId, now: Date): CrmData {
  const lead = data.leads.find((item) => item.id === leadId);
  if (!lead || lead.stage === stage) return data;
  const today = dateString(now);
  const followUpByStage: Partial<Record<StageId, FollowUp>> = {
    contacted: { due: addDays(today, data.settings.reminderDays), note: "Check if they want to book", done: false },
    visit: { due: addDays(today, 1), note: "Confirm the visit time", done: false },
    new: { due: today, note: "First call", done: false }
  };
  const followUp = followUpByStage[stage] ?? (lead.followUp ? { ...lead.followUp, done: true } : null);
  return {
    ...data,
    leads: data.leads.map((item) => (item.id === leadId ? { ...item, stage, followUp } : item)),
    activity: logged(
      data,
      `${leadLabel(lead.number)} moved from ${data.settings.stageNames[lead.stage]} to ${data.settings.stageNames[stage]}.`,
      now
    )
  };
}

export function completeFollowUp(data: CrmData, leadId: string, now: Date): CrmData {
  const lead = data.leads.find((item) => item.id === leadId);
  if (!lead?.followUp || lead.followUp.done) return data;
  return {
    ...data,
    leads: data.leads.map((item) => (item.id === leadId && item.followUp ? { ...item, followUp: { ...item.followUp, done: true } } : item)),
    activity: logged(data, `Follow-up done for ${leadLabel(lead.number)}: ${lead.followUp.note}.`, now)
  };
}

export function updateSettings(data: CrmData, settings: CrmSettings, now: Date): CrmData {
  const sources = [...new Set(settings.sources.map((source) => cleanText(source, 40)).filter(Boolean))].slice(0, 8);
  const stageNames = Object.fromEntries(
    stageIds.map((id) => [id, cleanText(settings.stageNames[id], 30) || defaultStageNames[id]])
  ) as Record<StageId, string>;
  return {
    ...data,
    settings: {
      stageNames,
      sources: sources.length > 0 ? sources : ["Website form"],
      reminderDays: clampWhole(settings.reminderDays, 0, 30, 2)
    },
    activity: logged(data, "Settings saved.", now)
  };
}

export function addMember(data: CrmData, name: string, role: string, now: Date): CrmData {
  const member: TeamMember = {
    id: makeId("member"),
    name: cleanText(name, 40) || `Team member ${data.team.length + 1}`,
    role: cleanText(role, 40)
  };
  return { ...data, team: [...data.team, member].slice(0, 12), activity: logged(data, `${member.name} added to the team.`, now) };
}

export function removeMember(data: CrmData, memberId: string, now: Date): CrmData {
  const member = data.team.find((item) => item.id === memberId);
  if (!member) return data;
  return {
    ...data,
    team: data.team.filter((item) => item.id !== memberId),
    leads: data.leads.map((lead) => (lead.assignee === memberId ? { ...lead, assignee: "" } : lead)),
    activity: logged(data, `${member.name} removed from the team. Their leads are unassigned.`, now)
  };
}

export function memberName(data: CrmData, memberId: string) {
  return data.team.find((member) => member.id === memberId)?.name ?? "";
}

export function defaultCrmData(now: Date): CrmData {
  const today = dateString(now);
  const team: TeamMember[] = [
    { id: "member-1", name: "Team member 1", role: "Calls and bookings" },
    { id: "member-2", name: "Technician 1", role: "AC service" },
    { id: "member-3", name: "Technician 2", role: "Home repairs" }
  ];
  const seed: [string, string, string, StageId, string, FollowUp | null, number][] = [
    ["AC not cooling", "North zone", "WhatsApp", "new", "member-2", { due: today, note: "First call", done: false }, 40],
    [
      "Ceiling fan repair",
      "East zone",
      "Website form",
      "new",
      "member-3",
      { due: addDays(today, -1), note: "First call", done: false },
      1500
    ],
    [
      "Split AC service",
      "South zone",
      "Website form",
      "contacted",
      "member-2",
      { due: addDays(today, -2), note: "Check if they want to book", done: false },
      3000
    ],
    [
      "Geyser repair",
      "Central zone",
      "WhatsApp",
      "contacted",
      "member-3",
      { due: addDays(today, 2), note: "Check if they want to book", done: false },
      2800
    ],
    ["Window AC service", "North zone", "WhatsApp", "visit", "member-2", { due: today, note: "Confirm the visit time", done: false }, 4300],
    [
      "Tap leak",
      "South zone",
      "Website form",
      "visit",
      "member-3",
      { due: addDays(today, 1), note: "Confirm the visit time", done: false },
      4400
    ],
    [
      "Wiring check",
      "Central zone",
      "Website form",
      "won",
      "member-3",
      { due: addDays(today, -3), note: "Confirm the visit time", done: true },
      7200
    ],
    ["Switchboard repair", "West zone", "WhatsApp", "lost", "", null, 8600]
  ];
  const leads: Lead[] = seed.map(([need, area, source, stage, assignee, followUp, minutes], index) => ({
    id: `lead-${index + 1}`,
    number: index + 1,
    name: `Customer ${index + 1}`,
    need,
    area,
    source,
    stage,
    assignee,
    followUp,
    createdAt: minutesAgo(now, minutes)
  }));
  const activity: ActivityItem[] = [
    { id: "a-5", at: minutesAgo(now, 40), text: "Lead 001 (Customer 1) added from WhatsApp. Added on the board." },
    { id: "a-4", at: minutesAgo(now, 200), text: "Lead 005 moved from Contacted to Visit booked." },
    { id: "a-3", at: minutesAgo(now, 900), text: "Follow-up done for Lead 007: Confirm the visit time." },
    { id: "a-2", at: minutesAgo(now, 1300), text: "Lead 007 moved from Visit booked to Won." },
    { id: "a-1", at: minutesAgo(now, 2000), text: "Lead 008 moved from New to Lost." }
  ];
  return {
    version: 1,
    leads,
    team,
    activity,
    settings: { stageNames: { ...defaultStageNames }, sources: ["Website form", "WhatsApp"], reminderDays: 2 },
    nextNumber: leads.length + 1
  };
}

function isLead(value: unknown): value is Lead {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.number === "number" &&
    typeof value.name === "string" &&
    typeof value.need === "string" &&
    typeof value.area === "string" &&
    typeof value.source === "string" &&
    typeof value.assignee === "string" &&
    stageIds.includes(value.stage as StageId) &&
    (value.followUp === null ||
      (isRecord(value.followUp) &&
        typeof value.followUp.due === "string" &&
        typeof value.followUp.note === "string" &&
        typeof value.followUp.done === "boolean"))
  );
}

/** Checks data read back from the browser, so a damaged or old copy is replaced instead of breaking the page. */
export function isCrmData(value: unknown): value is CrmData {
  if (!isRecord(value) || value.version !== 1 || typeof value.nextNumber !== "number") return false;
  const settings = value.settings;
  return (
    Array.isArray(value.leads) &&
    value.leads.every(isLead) &&
    Array.isArray(value.team) &&
    value.team.every((member) => isRecord(member) && typeof member.id === "string" && typeof member.name === "string") &&
    Array.isArray(value.activity) &&
    isRecord(settings) &&
    isRecord(settings.stageNames) &&
    stageIds.every((id) => typeof (settings.stageNames as Record<string, unknown>)[id] === "string") &&
    Array.isArray(settings.sources) &&
    typeof settings.reminderDays === "number"
  );
}
