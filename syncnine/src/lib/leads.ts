/**
 * Lead rules shared by the pages, actions and the webhook: stages, where a lead came from, lead links, form answers
 * and follow-up dates. Pure, so it is unit tested. The database keeps one open lead per person (capture_lead()).
 */

export const leadStages = ["new", "contacted", "booked", "won", "lost"] as const;
export type LeadStage = (typeof leadStages)[number];
export type StageNames = Record<LeadStage, string>;
export const openStages = ["new", "contacted", "booked"] as const satisfies readonly LeadStage[];
export const isOpenStage = (stage: LeadStage) => stage === "new" || stage === "contacted" || stage === "booked";

export const defaultStageNames: StageNames = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  won: "Won",
  lost: "Lost"
};

/** The business's own stage names, with the usual one for any that is missing. */
export function stageNamesFrom(value: unknown): StageNames {
  const saved = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    leadStages.map((stage) => {
      const name = saved[stage];
      return [stage, typeof name === "string" && name.trim() ? name.trim().slice(0, 24) : defaultStageNames[stage]];
    })
  ) as StageNames;
}

/** The stage a lead usually moves to next, or null at the end. */
export function nextStage(stage: LeadStage): LeadStage | null {
  if (stage === "new") return "contacted";
  if (stage === "contacted") return "booked";
  if (stage === "booked") return "won";
  return null;
}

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
export const manualSources = ["Phone call", "Walk-in", "Referral", "Event", "Other"] as const;

/** Forms whose answers make a lead: lead forms and bookings, not surveys or support requests. */
export const isLeadForm = (category: string) => category === "LEAD_GENERATION" || category === "APPOINTMENT_BOOKING";

export const safeStage = (value: string) =>
  (leadStages as readonly string[]).includes(value) ? (value as LeadStage) : null;
export const safeSource = (value: string) =>
  (leadSources as readonly string[]).includes(value) ? (value as LeadSource) : null;

/* Lead links ------------------------------------------------------------------------------------------------------ */

// No 0, O, 1, I or L: people read these aloud and type them from posters.
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A link's code: 5 letters and digits. */
export function newLinkCode(
  random: (length: number) => Uint8Array = (length) => crypto.getRandomValues(new Uint8Array(length))
) {
  let code = "";
  while (code.length < 5) {
    // Bytes past the last whole set of letters are dropped, so every letter is as likely.
    for (const byte of random(8)) {
      if (code.length < 5 && byte < 256 - (256 % codeLetters.length)) code += codeLetters[byte % codeLetters.length];
    }
  }
  return code;
}

/** The ready message, ending in the code SyncNine looks for when the customer sends it. */
export const linkMessage = (message: string, code: string) => `${message.trim()} (Ref ${code})`;

/** The link behind a lead link and its QR code: opens a WhatsApp chat with the message typed in. */
export const linkUrl = (phone: string, message: string, code: string) =>
  `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(linkMessage(message, code))}`;

/** The link code in a message, or "" (customers may add their own words around it). */
export function linkCodeIn(text: string) {
  return (/\bref[\s:.#-]{1,3}([a-z0-9]{4,8})\b/i.exec(text)?.[1] ?? "").toUpperCase();
}

/** What the customer wrote besides the link's code. */
export const withoutLinkCode = (text: string) =>
  text
    .replace(/\(?\bref[\s:.#-]{1,3}[a-z0-9]{4,8}\b\)?/i, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

/* Form answers ---------------------------------------------------------------------------------------------------- */

/** "Service: Haircut, Date: 2026-12-30", for the card. */
export function answerSummary(answers: Record<string, unknown>, max = 300) {
  return Object.entries(answers)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([label, value]) => `${label}: ${String(value)}`)
    .join(", ")
    .slice(0, max);
}

/* Follow-ups ------------------------------------------------------------------------------------------------------- */

export type FollowUpState = "none" | "overdue" | "today" | "upcoming";

/** Where a follow-up date stands on `today` (both YYYY-MM-DD in the business's time zone). */
export function followUpState(date: string | null, today: string): FollowUpState {
  if (!date) return "none";
  return date < today ? "overdue" : date === today ? "today" : "upcoming";
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** "29 Dec", with the year when it isn't this one. */
export function dateLabel(date: string | null, today: string) {
  if (!date) return "";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" })
  });
}

/** Monday of the week `today` is in. */
export function weekStart(today: string) {
  const day = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDate(today, -day);
}

export const isDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** What to call a lead with no name: their @name, number, or "Someone on Instagram". */
export function leadName(lead: { name: string; username: string; phone: string; channel: string | null }) {
  if (lead.name) return lead.name;
  if (lead.username) return `@${lead.username}`;
  if (lead.phone) return `+${lead.phone}`;
  return lead.channel === "instagram"
    ? "Someone on Instagram"
    : lead.channel === "facebook"
      ? "Someone on Facebook"
      : "No name";
}
