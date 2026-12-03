import { addDays, clampWhole, cleanText, dateString, isRecord, makeId, minutesAgo, shortDate, zones } from "@/lib/samples/common";
import { addLead, type CrmData, leadLabel, memberName } from "@/lib/samples/crm";

/**
 * The enquiry workflow sample: an enquiry goes through capture, qualification (area and urgency rules), a CRM
 * entry and a scheduled follow-up, with a log line for each step. Its leads land in the lead pipeline sample.
 */

export const urgencies = [
  { id: "today", label: "Today" },
  { id: "this-week", label: "This week" },
  { id: "just-asking", label: "Just asking" }
] as const;
export type Urgency = (typeof urgencies)[number]["id"];

export type WorkflowRules = {
  /** Zones the business visits. An enquiry from anywhere else is declined politely and not added to the CRM. */
  servedAreas: string[];
  /** For "Today" enquiries: call back within this many hours. */
  urgentCallbackHours: number;
  /** For "This week" enquiries: follow up after this many days. */
  followUpDays: number;
  /** For "Just asking" enquiries: follow up after this many days. */
  slowFollowUpDays: number;
  /** Who picks up an enquiry from each zone: a team member's id from the lead pipeline, or "" for nobody. */
  assignByArea: Record<string, string>;
};

export type StepId = "capture" | "qualify" | "crm" | "follow-up";
export type StepResult = { id: StepId; title: string; status: "done" | "stopped" | "skipped"; detail: string };
export type Enquiry = { name: string; need: string; area: string; urgency: Urgency };
export type Run = {
  id: string;
  at: string;
  enquiry: Enquiry;
  steps: StepResult[];
  outcome: "added" | "declined";
  leadNumber: number | null;
};
export type WorkflowData = { version: 1; rules: WorkflowRules; runs: Run[] };

export const stepTitles: Record<StepId, string> = {
  capture: "Capture the enquiry",
  qualify: "Check area and urgency",
  crm: "Add it to the CRM",
  "follow-up": "Schedule the follow-up"
};

export const defaultRules: WorkflowRules = {
  servedAreas: ["North zone", "South zone", "East zone", "Central zone"],
  urgentCallbackHours: 2,
  followUpDays: 1,
  slowFollowUpDays: 3,
  assignByArea: {
    "North zone": "member-2",
    "South zone": "member-2",
    "East zone": "member-3",
    "Central zone": "member-3",
    "West zone": ""
  }
};

export function urgencyLabel(urgency: Urgency) {
  return urgencies.find((item) => item.id === urgency)?.label ?? urgency;
}

/** Runs one enquiry through the rules. Returns the run (for the log) and the CRM data with the new lead, if any. */
export function runWorkflow(input: Enquiry, rules: WorkflowRules, crm: CrmData, now: Date): { run: Run; crm: CrmData } {
  const enquiry: Enquiry = {
    name: cleanText(input.name, 60),
    need: cleanText(input.need, 80) || "Not given",
    area: cleanText(input.area, 40),
    urgency: input.urgency
  };
  const steps: StepResult[] = [
    {
      id: "capture",
      title: stepTitles.capture,
      status: "done",
      detail: `Website form enquiry received: ${enquiry.need}, ${enquiry.area || "no area given"}, needed ${urgencyLabel(enquiry.urgency).toLowerCase()}.`
    }
  ];
  const base = { id: makeId("run"), at: now.toISOString(), enquiry };

  if (!rules.servedAreas.includes(enquiry.area)) {
    steps.push({
      id: "qualify",
      title: stepTitles.qualify,
      status: "stopped",
      detail: `${enquiry.area || "That area"} isn't an area the team visits. The customer gets a polite reply and the enquiry stops here.`
    });
    steps.push({ id: "crm", title: stepTitles.crm, status: "skipped", detail: "Skipped: the enquiry didn't pass the area check." });
    steps.push({ id: "follow-up", title: stepTitles["follow-up"], status: "skipped", detail: "Skipped: there's no lead to follow up." });
    return { run: { ...base, steps, outcome: "declined", leadNumber: null }, crm };
  }

  const priority = enquiry.urgency === "today" ? "high priority" : enquiry.urgency === "this-week" ? "normal priority" : "low priority";
  steps.push({
    id: "qualify",
    title: stepTitles.qualify,
    status: "done",
    detail: `${enquiry.area} is served. Needed ${urgencyLabel(enquiry.urgency).toLowerCase()}, so it's ${priority}.`
  });

  const days = enquiry.urgency === "today" ? 0 : enquiry.urgency === "this-week" ? rules.followUpDays : rules.slowFollowUpDays;
  const note = enquiry.urgency === "today" ? `Call back within ${rules.urgentCallbackHours} hours` : "First call";
  const assignee = crm.team.some((member) => member.id === rules.assignByArea[enquiry.area])
    ? (rules.assignByArea[enquiry.area] ?? "")
    : "";
  const added = addLead(
    crm,
    {
      name: enquiry.name,
      need: enquiry.need,
      area: enquiry.area,
      source: "Website form",
      assignee,
      followUpDays: days,
      followUpNote: note
    },
    now,
    "Added by the enquiry workflow"
  );
  const assigned = assignee ? `assigned to ${memberName(added.data, assignee)}` : "with nobody assigned yet";
  steps.push({
    id: "crm",
    title: stepTitles.crm,
    status: "done",
    detail: `Added as ${leadLabel(added.lead.number)} (${added.lead.name}) in ${crm.settings.stageNames.new}, ${assigned}.`
  });
  const due = addDays(dateString(now), days);
  steps.push({
    id: "follow-up",
    title: stepTitles["follow-up"],
    status: "done",
    detail: `${note}, due ${days === 0 ? "today" : shortDate(due)}. It shows in the pipeline's follow-ups.`
  });
  return { run: { ...base, steps, outcome: "added", leadNumber: added.lead.number }, crm: added.data };
}

export function addRun(data: WorkflowData, run: Run): WorkflowData {
  return { ...data, runs: [run, ...data.runs].slice(0, 40) };
}

export function cleanRules(rules: WorkflowRules): WorkflowRules {
  return {
    servedAreas: zones.filter((zone) => rules.servedAreas.includes(zone)),
    urgentCallbackHours: clampWhole(rules.urgentCallbackHours, 1, 24, defaultRules.urgentCallbackHours),
    followUpDays: clampWhole(rules.followUpDays, 0, 14, defaultRules.followUpDays),
    slowFollowUpDays: clampWhole(rules.slowFollowUpDays, 0, 30, defaultRules.slowFollowUpDays),
    assignByArea: Object.fromEntries(zones.map((zone) => [zone, String(rules.assignByArea[zone] ?? "")]))
  };
}

export function defaultWorkflowData(now: Date): WorkflowData {
  const declined: Run = {
    id: "run-1",
    at: minutesAgo(now, 300),
    enquiry: { name: "Customer 8", need: "Switchboard repair", area: "West zone", urgency: "this-week" },
    outcome: "declined",
    leadNumber: null,
    steps: [
      {
        id: "capture",
        title: stepTitles.capture,
        status: "done",
        detail: "Website form enquiry received: Switchboard repair, West zone, needed this week."
      },
      {
        id: "qualify",
        title: stepTitles.qualify,
        status: "stopped",
        detail: "West zone isn't an area the team visits. The customer gets a polite reply and the enquiry stops here."
      },
      { id: "crm", title: stepTitles.crm, status: "skipped", detail: "Skipped: the enquiry didn't pass the area check." },
      { id: "follow-up", title: stepTitles["follow-up"], status: "skipped", detail: "Skipped: there's no lead to follow up." }
    ]
  };
  return { version: 1, rules: { ...defaultRules, assignByArea: { ...defaultRules.assignByArea } }, runs: [declined] };
}

/** Checks data read back from the browser, so a damaged or old copy is replaced instead of breaking the page. */
export function isWorkflowData(value: unknown): value is WorkflowData {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.runs)) return false;
  const rules = value.rules;
  return (
    isRecord(rules) &&
    Array.isArray(rules.servedAreas) &&
    typeof rules.urgentCallbackHours === "number" &&
    typeof rules.followUpDays === "number" &&
    typeof rules.slowFollowUpDays === "number" &&
    isRecord(rules.assignByArea) &&
    value.runs.every((run) => isRecord(run) && Array.isArray(run.steps) && isRecord(run.enquiry) && typeof run.at === "string")
  );
}
