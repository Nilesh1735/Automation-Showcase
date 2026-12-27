import { describe, expect, it } from "vitest";
import { currentHref } from "@/components/AppNav";
import { safeSearch } from "@/lib/domain";
import {
  answerSummary,
  dateLabel,
  defaultStageNames,
  followUpState,
  isDate,
  isLeadForm,
  leadName,
  linkCodeIn,
  linkMessage,
  linkUrl,
  newLinkCode,
  nextStage,
  shiftDate,
  stageNamesFrom,
  weekStart,
  withoutLinkCode
} from "@/lib/leads";
import { chatHref } from "@/lib/leads-query";

describe("stages", () => {
  it("uses the business's names and fills in missing ones", () => {
    expect(stageNamesFrom({ new: "Fresh", contacted: "  ", won: "Customer" })).toEqual({
      ...defaultStageNames,
      new: "Fresh",
      won: "Customer"
    });
    expect(stageNamesFrom(null)).toEqual(defaultStageNames);
    expect(stageNamesFrom({ new: "x".repeat(60) }).new).toHaveLength(24);
  });
  it("moves one stage at a time and stops at won and lost", () => {
    expect(nextStage("new")).toBe("contacted");
    expect(nextStage("contacted")).toBe("booked");
    expect(nextStage("booked")).toBe("won");
    expect(nextStage("won")).toBeNull();
    expect(nextStage("lost")).toBeNull();
  });
  it("counts lead and booking forms, not the others", () => {
    expect(isLeadForm("LEAD_GENERATION")).toBe(true);
    expect(isLeadForm("APPOINTMENT_BOOKING")).toBe(true);
    expect(isLeadForm("SURVEY")).toBe(false);
    expect(isLeadForm("CUSTOMER_SUPPORT")).toBe(false);
  });
});

describe("lead links", () => {
  it("makes codes the database takes, without letters that look alike", () => {
    for (let index = 0; index < 200; index += 1) expect(newLinkCode()).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
    // Bytes that would favour the first letters are skipped.
    const bytes = [255, 254, 0, 1, 2, 3, 4, 5];
    expect(newLinkCode(() => new Uint8Array(bytes))).toBe("ABCDE");
  });
  it("finds the code in what the customer sends, even with their own words", () => {
    const message = linkMessage("Hi, I'd like to know more.", "K7P2M");
    expect(message).toBe("Hi, I'd like to know more. (Ref K7P2M)");
    expect(linkCodeIn(message)).toBe("K7P2M");
    expect(linkCodeIn("table for two please (ref k7p2m) thanks")).toBe("K7P2M");
    expect(linkCodeIn("Ref: K7P2M")).toBe("K7P2M");
    expect(linkCodeIn("What's your reference number?")).toBe("");
    expect(linkCodeIn("refund please")).toBe("");
    expect(withoutLinkCode(message)).toBe("Hi, I'd like to know more.");
    expect(withoutLinkCode("table for two (Ref K7P2M) at 8")).toBe("table for two at 8");
  });
  it("opens WhatsApp with the message typed in", () => {
    expect(linkUrl("+91 98000 00001", "Hi & hello", "K7P2M")).toBe(
      "https://wa.me/919800000001?text=Hi%20%26%20hello%20(Ref%20K7P2M)"
    );
  });
});

describe("follow-ups and dates", () => {
  it("sorts dates into overdue, today and upcoming", () => {
    expect(followUpState(null, "2026-12-27")).toBe("none");
    expect(followUpState("2026-12-26", "2026-12-27")).toBe("overdue");
    expect(followUpState("2026-12-27", "2026-12-27")).toBe("today");
    expect(followUpState("2027-01-01", "2026-12-27")).toBe("upcoming");
  });
  it("counts weeks from Monday and moves dates across months", () => {
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-12-30")).toBe(true);
    expect(dateLabel("2027-01-01", "2026-12-27")).toBe("1 Jan 2027");
    expect(dateLabel("2026-12-30", "2026-12-27")).toBe("30 Dec");
  });
});

describe("showing a lead", () => {
  it("names people by what is known", () => {
    const nobody = { name: "", username: "", phone: "", channel: null };
    expect(leadName({ ...nobody, name: "Customer 1" })).toBe("Customer 1");
    expect(leadName({ ...nobody, username: "customer1" })).toBe("@customer1");
    expect(leadName({ ...nobody, phone: "919800000001" })).toBe("+919800000001");
    expect(leadName({ ...nobody, channel: "instagram" })).toBe("Someone on Instagram");
    expect(leadName(nobody)).toBe("No name");
  });
  it("sums up form answers and skips empty ones", () => {
    expect(answerSummary({ Service: "Haircut", Date: "2026-12-30", Notes: "" })).toBe(
      "Service: Haircut, Date: 2026-12-30"
    );
  });
  it("opens the chat on the right channel, or nothing without one", () => {
    expect(chatHref({ contacts: { conversations: [{ id: "c1", channel: "instagram" }] } })).toBe(
      "/instagram/messages?c=c1"
    );
    expect(chatHref({ contacts: { conversations: [] } })).toBe("");
    expect(chatHref({ contacts: null })).toBe("");
  });
  it("marks only one menu item as current", () => {
    const hrefs = ["/leads", "/leads/follow-ups", "/leads/settings"];
    expect(currentHref("/leads", hrefs)).toBe("/leads");
    expect(currentHref("/leads/follow-ups", hrefs)).toBe("/leads/follow-ups");
    expect(currentHref("/leads/0b6f8a9e", hrefs)).toBe("/leads");
    expect(currentHref("/leadsheet", hrefs)).toBeUndefined();
  });
  it("keeps searches safe inside a filter", () => {
    expect(safeSearch("+91 98000 00001")).toBe("919800000001");
    expect(safeSearch("a,b)%*(c")).toBe("abc");
  });
});
