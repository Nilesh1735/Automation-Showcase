/**
 * Pure rules shared by pages, actions, the webhook and the scheduler: reply windows, rule matching, opening hours,
 * phone numbers, CSV import and the calendar. No database or network here, so all of it is unit tested.
 */

export type Channel = "whatsapp" | "instagram" | "facebook";
export const channelNames: Record<Channel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook"
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Cleans text from a form: no control characters, trimmed, capped. */
export function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.replace(controlCharacters, "").trim().slice(0, max);
}

/** Keeps a search to characters that are safe inside a PostgREST filter. */
export function safeSearch(value: string) {
  const text = value
    .replace(/[^\p{L}\p{N} @._+-]/gu, "")
    .trim()
    .slice(0, 60);
  // Numbers are kept without "+" or spaces, so "+91 98765 43210" finds 919876543210.
  return /^\+?[\d\s-]+$/.test(text) ? text.replace(/[^\d]/g, "") : text;
}

/* Reply windows ------------------------------------------------------------------------------------------------------ */

const hour = 60 * 60_000;

export type ReplyWindow =
  /** Free text allowed. */
  | { state: "open"; closesAt: Date }
  /** Instagram and Messenger from 24 hours to 7 days: a human agent reply. */
  | { state: "human-agent"; closesAt: Date }
  /** WhatsApp after 24 hours: an approved template only. */
  | { state: "template-only" }
  /** Instagram and Messenger after 7 days, or nobody has written yet: nothing can be sent. */
  | { state: "closed" };

/**
 * What can be sent now, from the time of the customer's last message. WhatsApp: free text for 24 hours, then
 * templates only. Instagram and Messenger: free replies for 24 hours, human agent replies up to 7 days, then nothing.
 */
export function replyWindow(channel: Channel, lastCustomerAt: Date | string | null, now: Date): ReplyWindow {
  if (!lastCustomerAt) return channel === "whatsapp" ? { state: "template-only" } : { state: "closed" };
  const last = new Date(lastCustomerAt).getTime();
  const since = now.getTime() - last;
  if (since < 24 * hour) return { state: "open", closesAt: new Date(last + 24 * hour) };
  if (channel === "whatsapp") return { state: "template-only" };
  if (since < 7 * 24 * hour) return { state: "human-agent", closesAt: new Date(last + 7 * 24 * hour) };
  return { state: "closed" };
}

/** Whether an open chat has waited longer than the reply time. */
export function isReplyDue(lastMessageFromCustomer: boolean, lastMessageAt: Date | string, minutes: number, now: Date) {
  return lastMessageFromCustomer && now.getTime() - new Date(lastMessageAt).getTime() > minutes * 60_000;
}

/* Automation rules ------------------------------------------------------------------------------------------------- */

export type MatchMode = "contains" | "exact" | "regex";
export type RuleLike = {
  id: string;
  keywords: string[];
  match: MatchMode;
  post_ids: string[];
  position: number;
  active: boolean;
};

function words(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Keywords from a comma-separated box: trimmed, lower case, no repeats, at most 20. */
export function parseKeywords(value: string, mode: MatchMode) {
  const list = value
    .split(mode === "regex" ? /\n/ : /[,\n]/)
    .map((item) => (mode === "regex" ? item.trim() : cleanText(item, 60).toLowerCase()))
    .filter(Boolean);
  return [...new Set(list)].slice(0, 20);
}

/**
 * Why a pattern can't be used, or "" when it can. Patterns are written by admins, but a pattern with a repeated
 * group inside another repeat can take seconds on a long message, so those are refused.
 */
/** Regex rules only look at the start of a message, so even a slow pattern finishes quickly. */
export const regexSampleLength = 300;

/**
 * Whether a regex rule pattern is safe to run on what customers type. Patterns that can take exponential or very
 * long time on a crafted message are refused: a repeated group like (a|aa)+, back-references, and more than two
 * open-ended repeats (* + {n,}) or four repeats in all.
 */
export function regexProblem(pattern: string) {
  if (pattern.length > 100) return "Keep each pattern under 100 characters.";
  if (/\\[1-9]|\\k</.test(pattern)) return "Back-references like \\1 aren't allowed.";
  let open = 0;
  let repeats = 0;
  let inClass = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const before = pattern[index - 1] ?? "";
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (inClass) {
      if (char === "]") inClass = false;
      continue;
    }
    if (char === "[") {
      inClass = true;
      continue;
    }
    let unbounded = char === "*" || char === "+";
    if (char === "?") {
      // (?: (?= (?! (?<, or a lazy suffix like +? or *?, isn't a repeat of its own.
      if (before === "(" || /[*+?}]/.test(before)) continue;
    } else if (char === "{") {
      const brace = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(index));
      if (!brace) continue;
      unbounded = brace[2] !== undefined && (brace[3] === "" || Number(brace[3]) > 50);
    } else if (!unbounded) continue;
    if (before === ")" && char !== "?")
      return "A repeat after a group, like (ab)+, isn't allowed. Repeat single characters instead.";
    repeats += 1;
    if (unbounded) open += 1;
  }
  if (open > 2) return "Use at most two open-ended repeats (* or +) in a pattern.";
  if (repeats > 4) return "Use at most four repeats in a pattern.";
  try {
    new RegExp(pattern, "iu");
    return "";
  } catch {
    return `"${pattern}" isn't a valid pattern.`;
  }
}

/**
 * Whether a rule's keywords match a message. No keywords: anything matches. contains: a keyword appears as whole
 * words. exact: the whole message is the keyword. regex: any pattern matches (case-insensitive).
 */
export function ruleMatches(rule: Pick<RuleLike, "keywords" | "match">, text: string) {
  if (rule.keywords.length === 0) return true;
  if (rule.match === "regex") {
    const sample = text.slice(0, regexSampleLength);
    return rule.keywords.some((pattern) => {
      if (regexProblem(pattern)) return false;
      return new RegExp(pattern, "iu").test(sample);
    });
  }
  const said = words(text).join(" ");
  return rule.keywords.some((keyword) => {
    const wanted = words(keyword).join(" ");
    if (!wanted) return false;
    return rule.match === "exact" ? said === wanted : ` ${said} `.includes(` ${wanted} `);
  });
}

/** The first active rule, in list order, that matches. Comment rules can be limited to some posts. */
export function findRule<T extends RuleLike>(rules: T[], text: string, postId = "") {
  return (
    [...rules]
      .filter((rule) => rule.active)
      .filter((rule) => rule.post_ids.length === 0 || (postId !== "" && rule.post_ids.includes(postId)))
      .sort((a, b) => a.position - b.position)
      .find((rule) => ruleMatches(rule, text)) ?? null
  );
}

/** Auto-replies a person can get: each rule once in 10 minutes, and 20 in an hour from all rules together. */
export const autoReplyLimits = { sameRuleMinutes: 10, perHour: 20 };

/**
 * Whether a rule may answer this person again, given the auto-replies they got in the last hour. Stops two bots
 * answering each other forever, and one person setting off paid template replies again and again.
 */
export function autoReplyRoom(recent: { rule_id: string | null; created_at: string }[], ruleId: string, now: Date) {
  if (recent.length >= autoReplyLimits.perHour) return false;
  const gap = autoReplyLimits.sameRuleMinutes * 60_000;
  return !recent.some((row) => row.rule_id === ruleId && now.getTime() - Date.parse(row.created_at) < gap);
}

/** WhatsApp message statuses in the order they happen; a status only moves forward. */
export const statusOrder = ["queued", "sent", "delivered", "read"];

/** The outside calls a group of delivery receipts takes: two per failure, two per 200 of each other status. */
export function receiptCalls(receipts: { status: string }[]) {
  let calls = 0;
  for (const status of ["failed", ...statusOrder.slice(1)]) {
    const count = receipts.filter((receipt) => receipt.status === status).length;
    calls += status === "failed" ? count * 2 : Math.ceil(count / 200) * 2;
  }
  return calls;
}

/** Fills {{username}} and {{name}} in a reply. */
export function fillReply(text: string, person: { username?: string; name?: string }) {
  return text
    .replaceAll("{{username}}", person.username ? `@${person.username}` : (person.name ?? ""))
    .replaceAll("{{name}}", person.name || person.username || "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** STOP and START from a WhatsApp customer. */
export function optKeyword(text: string): "stop" | "start" | null {
  const said = words(text).join(" ");
  if (said === "stop" || said === "unsubscribe") return "stop";
  if (said === "start") return "start";
  return null;
}

/* Opening hours ---------------------------------------------------------------------------------------------------- */

export type OpeningDay = { open: boolean; from: string; to: string };
export const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** The weekday (0 = Monday) and "HH:MM" of a moment in a time zone. */
export function localTime(now: Date, timeZone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);
  }
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const day = weekDays.indexOf(get("weekday") as (typeof weekDays)[number]);
  return { day: Math.max(day, 0), time: `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}` };
}

export function isWithinHours(hours: OpeningDay[], now: Date, timeZone: string) {
  const { day, time } = localTime(now, timeZone);
  const today = hours[day];
  if (!today?.open) return false;
  return today.from <= today.to ? time >= today.from && time < today.to : time >= today.from || time < today.to;
}

/** The away message goes once per customer every 12 hours, only outside opening hours. */
export function shouldSendAway(
  settings: { away_on: boolean; away_text: string; away_hours: OpeningDay[]; time_zone: string },
  awaySentAt: Date | string | null,
  now: Date
) {
  if (!settings.away_on || !settings.away_text.trim()) return false;
  if (isWithinHours(settings.away_hours, now, settings.time_zone)) return false;
  return !awaySentAt || now.getTime() - new Date(awaySentAt).getTime() >= 12 * hour;
}

export function isValidHours(value: unknown): value is OpeningDay[] {
  return (
    Array.isArray(value) &&
    value.length === 7 &&
    value.every(
      (day) =>
        day &&
        typeof day === "object" &&
        typeof day.open === "boolean" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(day.from) &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(day.to)
    )
  );
}

/* Phone numbers and CSV --------------------------------------------------------------------------------------------- */

/** A number in WhatsApp's format: country code and number, digits only. Null when it can't be one. */
export function normalizePhone(value: string) {
  let digits = value.replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** Numbers pasted one per line or separated by commas. Returns the good ones (no repeats) and the rejected text. */
export function parsePastedNumbers(text: string) {
  const good: string[] = [];
  const bad: string[] = [];
  for (const item of text.split(/[\n,;]+/)) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const phone = normalizePhone(trimmed);
    if (phone) {
      if (!good.includes(phone)) good.push(phone);
    } else {
      bad.push(trimmed.slice(0, 40));
    }
  }
  return { good, bad };
}

/** Reads CSV text (commas or semicolons, quoted fields, a header row). At most `maxRows` rows. */
export function parseCsv(text: string, maxRows = 10_000) {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (quoted) {
      if (char === '"' && clean[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && clean[index + 1] === "\n") index += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
      if (rows.length > maxRows) break;
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);
  }
  const [header = [], ...body] = rows;
  return { columns: header.map((name, index) => name || `Column ${index + 1}`), rows: body.slice(0, maxRows) };
}

/** Guesses which column holds phone numbers and which holds names. */
export function guessColumns(columns: string[]) {
  const find = (pattern: RegExp) => columns.findIndex((name) => pattern.test(name.toLowerCase()));
  return { phone: Math.max(find(/phone|mobile|whatsapp|number|contact/), 0), name: find(/name/) };
}

/* Calendar ------------------------------------------------------------------------------------------------------- */

export function dateKey(date: Date, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
      date
    );
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Six weeks of dates (YYYY-MM-DD) starting on the Monday on or before the 1st of the month (month is 1 to 12). */
export function monthGrid(year: number, month: number) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) =>
    new Date(Date.UTC(year, month - 1, 1 - offset + index)).toISOString().slice(0, 10)
  );
}

/** "2026-12" from a query value, or the month of `now` in the time zone. */
export function parseMonth(value: string | undefined, now: Date, timeZone: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return { year, month };
  }
  const [year, month] = dateKey(now, timeZone).split("-").map(Number);
  return { year: year ?? 2026, month: month ?? 1 };
}

export function shiftMonth({ year, month }: { year: number; month: number }, by: number) {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * A wall-clock time typed in the business's time zone ("2026-12-20T10:30") as a real moment. Uses the zone's offset
 * at that moment, found by formatting the UTC guess back into the zone.
 */
export function zonedTimeToUtc(local: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const guess = Date.UTC(y ?? 0, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0);
  const offsetAt = (instant: number) => {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      }).formatToParts(new Date(instant));
      const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
      return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - instant;
    } catch {
      return 0;
    }
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

/** A moment shown as "2026-12-20T10:30" in the time zone, for datetime-local inputs. */
export function utcToZonedInput(date: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).formatToParts(date);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  } catch {
    return date.toISOString().slice(0, 16);
  }
}

/**
 * Time zones offered in the settings, always with the one that is saved: a list without it would show the first zone
 * instead, and the next save would move the whole workspace there. JavaScript still lists India as Asia/Calcutta.
 */
export function timeZones(saved: string) {
  let listed: string[] = [];
  try {
    listed = Intl.supportedValuesOf("timeZone");
  } catch {
    // Older runtimes have no list; the saved zone and the two below still work.
  }
  const zones = listed.map((zone) => (zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone));
  return [...new Set([...zones, "Asia/Kolkata", "UTC", saved].filter(Boolean))].sort();
}
