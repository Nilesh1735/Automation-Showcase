import { describe, expect, it } from "vitest";
import {
  cleanText,
  fillReply,
  findRule,
  guessColumns,
  isValidHours,
  isWithinHours,
  monthGrid,
  normalizePhone,
  type OpeningDay,
  optKeyword,
  parseCsv,
  parseKeywords,
  parseMonth,
  parsePastedNumbers,
  type RuleLike,
  regexProblem,
  replyWindow,
  ruleMatches,
  shiftMonth,
  shouldSendAway,
  timeZones,
  utcToZonedInput,
  zonedTimeToUtc
} from "@/lib/domain";

const now = new Date("2026-12-17T10:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("replyWindow", () => {
  it("lets WhatsApp send free text for 24 hours, then templates only", () => {
    expect(replyWindow("whatsapp", hoursAgo(23), now).state).toBe("open");
    expect(replyWindow("whatsapp", hoursAgo(25), now).state).toBe("template-only");
    expect(replyWindow("whatsapp", null, now).state).toBe("template-only");
  });
  it("gives Instagram and Messenger a human agent window up to 7 days, then closes", () => {
    expect(replyWindow("instagram", hoursAgo(2), now).state).toBe("open");
    expect(replyWindow("facebook", hoursAgo(30), now).state).toBe("human-agent");
    expect(replyWindow("facebook", hoursAgo(24 * 7 + 1), now).state).toBe("closed");
    expect(replyWindow("instagram", null, now).state).toBe("closed");
  });
  it("says when the free window closes", () => {
    const window = replyWindow("whatsapp", hoursAgo(20), now);
    expect(window.state === "open" && window.closesAt.toISOString()).toBe("2026-12-17T14:00:00.000Z");
  });
});

const rule = (id: string, position: number, keywords: string[], extra: Partial<RuleLike> = {}): RuleLike => ({
  id,
  position,
  keywords,
  match: "contains",
  post_ids: [],
  active: true,
  ...extra
});

describe("rules", () => {
  it("matches whole words, ignoring case and punctuation", () => {
    expect(ruleMatches({ keywords: ["price"], match: "contains" }, "What's the PRICE?")).toBe(true);
    expect(ruleMatches({ keywords: ["price"], match: "contains" }, "priceless")).toBe(false);
    expect(ruleMatches({ keywords: ["how much"], match: "contains" }, "Hi, how much is it")).toBe(true);
  });
  it("matches exact messages only when the whole message is the keyword", () => {
    expect(ruleMatches({ keywords: ["hi"], match: "exact" }, "Hi!")).toBe(true);
    expect(ruleMatches({ keywords: ["hi"], match: "exact" }, "hi there")).toBe(false);
  });
  it("matches patterns and refuses slow ones", () => {
    expect(ruleMatches({ keywords: ["^order\\s*#?\\d+"], match: "regex" }, "Order #123")).toBe(true);
    expect(ruleMatches({ keywords: ["(a+)+$"], match: "regex" }, "aaaa")).toBe(false);
    expect(regexProblem("(a+)+")).not.toBe("");
    expect(regexProblem("[")).toContain("isn't a valid pattern");
    expect(regexProblem("price|cost")).toBe("");
  });
  it("matches anything when a rule has no keywords", () => {
    expect(ruleMatches({ keywords: [], match: "contains" }, "anything")).toBe(true);
  });
  it("picks the first active rule in list order, and limits comment rules to their posts", () => {
    const rules = [
      rule("later", 2, ["price"]),
      rule("off", 0, ["price"], { active: false }),
      rule("first", 1, ["price"]),
      rule("post-only", -1, ["price"], { post_ids: ["POST_9"] })
    ];
    expect(findRule(rules, "price?")?.id).toBe("first");
    expect(findRule(rules, "price?", "POST_9")?.id).toBe("post-only");
    expect(findRule(rules, "hello")).toBeNull();
  });
  it("reads keywords from the box without repeats", () => {
    expect(parseKeywords("Price, cost,price\nrate", "contains")).toEqual(["price", "cost", "rate"]);
    expect(parseKeywords("^a\nb$", "regex")).toEqual(["^a", "b$"]);
  });
  it("fills {{username}} and {{name}}", () => {
    expect(fillReply("Thanks {{username}}!", { username: "lead004" })).toBe("Thanks @lead004!");
    expect(fillReply("Hi {{name}}, thanks", { name: "Customer 1" })).toBe("Hi Customer 1, thanks");
    expect(fillReply("Hi {{name}} there", {})).toBe("Hi there");
  });
  it("reads STOP and START", () => {
    expect(optKeyword(" Stop ")).toBe("stop");
    expect(optKeyword("UNSUBSCRIBE")).toBe("stop");
    expect(optKeyword("start")).toBe("start");
    expect(optKeyword("please stop sending")).toBeNull();
  });
  it("cleans form text", () => {
    expect(cleanText(" a\u0000b ", 10)).toBe("ab");
    expect(cleanText(42, 10)).toBe("");
    expect(cleanText("abcdef", 3)).toBe("abc");
  });
});

const week = (day: OpeningDay): OpeningDay[] => Array.from({ length: 7 }, () => ({ ...day }));

describe("opening hours and the away message", () => {
  const nineToSix = week({ open: true, from: "09:00", to: "18:00" });
  it("knows when the business is open in its own time zone", () => {
    // 10:00 UTC on Thursday is 15:30 in Kolkata.
    expect(isWithinHours(nineToSix, now, "Asia/Kolkata")).toBe(true);
    // ... and 02:00 in Los Angeles.
    expect(isWithinHours(nineToSix, now, "America/Los_Angeles")).toBe(false);
  });
  it("handles days that run past midnight", () => {
    const lateNight = week({ open: true, from: "22:00", to: "02:00" });
    expect(isWithinHours(lateNight, new Date("2026-12-17T23:30:00Z"), "UTC")).toBe(true);
    expect(isWithinHours(lateNight, new Date("2026-12-17T01:30:00Z"), "UTC")).toBe(true);
    expect(isWithinHours(lateNight, new Date("2026-12-17T12:00:00Z"), "UTC")).toBe(false);
  });
  it("treats a closed day as closed", () => {
    expect(isWithinHours(week({ open: false, from: "00:00", to: "23:59" }), now, "UTC")).toBe(false);
  });
  it("sends the away message outside hours, once every 12 hours", () => {
    const settings = {
      away_on: true,
      away_text: "We're away",
      away_hours: nineToSix,
      time_zone: "America/Los_Angeles"
    };
    expect(shouldSendAway(settings, null, now)).toBe(true);
    expect(shouldSendAway(settings, hoursAgo(3), now)).toBe(false);
    expect(shouldSendAway(settings, hoursAgo(13), now)).toBe(true);
    expect(shouldSendAway({ ...settings, time_zone: "Asia/Kolkata" }, null, now)).toBe(false);
    expect(shouldSendAway({ ...settings, away_on: false }, null, now)).toBe(false);
    expect(shouldSendAway({ ...settings, away_text: "  " }, null, now)).toBe(false);
  });
  it("checks the hours sent from the form", () => {
    expect(isValidHours(nineToSix)).toBe(true);
    expect(isValidHours(nineToSix.slice(1))).toBe(false);
    expect(isValidHours(week({ open: true, from: "24:00", to: "18:00" }))).toBe(false);
  });
});

describe("phone numbers and CSV", () => {
  it("puts numbers in WhatsApp's format", () => {
    expect(normalizePhone("+91 98000 00001")).toBe("919800000001");
    expect(normalizePhone("0044 (20) 7946-0000")).toBe("442079460000");
    expect(normalizePhone("98000")).toBeNull();
    expect(normalizePhone("0919800000001")).toBeNull();
  });
  it("reads pasted numbers and keeps the bad ones aside", () => {
    expect(parsePastedNumbers("+919800000001\n919800000001, 12; +447700900000")).toEqual({
      good: ["919800000001", "447700900000"],
      bad: ["12"]
    });
  });
  it("reads CSV with quotes, semicolons and a byte order mark", () => {
    expect(parseCsv('\uFEFFName,Phone\n"Customer, 1",+919800000001\r\n"Say ""hi""",919800000002\n')).toEqual({
      columns: ["Name", "Phone"],
      rows: [
        ["Customer, 1", "+919800000001"],
        ['Say "hi"', "919800000002"]
      ]
    });
    expect(parseCsv("Name;Mobile\nLead 004;919800000004").rows).toEqual([["Lead 004", "919800000004"]]);
    expect(parseCsv("Phone\n1\n2\n3", 2).rows).toHaveLength(2);
  });
  it("guesses the phone and name columns", () => {
    expect(guessColumns(["Full name", "WhatsApp number"])).toEqual({ phone: 1, name: 0 });
    expect(guessColumns(["a", "b"])).toEqual({ phone: 0, name: -1 });
  });
});

describe("calendar and time zones", () => {
  it("lays out six weeks from the Monday before the 1st", () => {
    const grid = monthGrid(2026, 12);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe("2026-11-30");
    expect(grid[1]).toBe("2026-12-01");
  });
  it("reads and moves months", () => {
    expect(parseMonth("2027-02", now, "UTC")).toEqual({ year: 2027, month: 2 });
    expect(parseMonth("2027-13", now, "UTC")).toEqual({ year: 2026, month: 12 });
    expect(parseMonth(undefined, new Date("2026-12-31T20:00:00Z"), "Asia/Kolkata")).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });
  it("turns a time typed in the business's zone into the real moment and back", () => {
    expect(zonedTimeToUtc("2026-12-20T10:30", "Asia/Kolkata")?.toISOString()).toBe("2026-12-20T05:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-01T09:00", "Europe/London")?.toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedTimeToUtc("not a time", "UTC")).toBeNull();
    expect(utcToZonedInput(new Date("2026-12-20T05:00:00Z"), "Asia/Kolkata")).toBe("2026-12-20T10:30");
  });
});

describe("time zones in the settings", () => {
  it("always lists the saved one, so saving the form can't move the workspace", () => {
    for (const saved of ["Asia/Kolkata", "Asia/Calcutta", "UTC", "Europe/Kyiv"]) {
      const zones = timeZones(saved);
      expect(zones).toContain(saved);
      expect(new Set(zones).size).toBe(zones.length);
    }
    expect(timeZones("Asia/Kolkata")).not.toContain("Asia/Calcutta");
  });
});
