import { describe, expect, it } from "vitest";
import {
  defaultAssistantData,
  isAssistantData,
  matchFaq,
  parsePhrases,
  replyTo,
  sendTeamReply,
  sendVisitorMessage,
  visitorChatId,
  wantsPerson
} from "@/lib/samples/assistant";
import { addDays, dateString } from "@/lib/samples/common";
import {
  addLead,
  completeFollowUp,
  defaultCrmData,
  followUpStatus,
  isCrmData,
  leadLabel,
  moveLead,
  nextStage,
  pendingFollowUps,
  previousStage,
  removeMember,
  updateSettings
} from "@/lib/samples/crm";
import { cleanRules, defaultRules, defaultWorkflowData, isWorkflowData, runWorkflow } from "@/lib/samples/workflow";

const now = new Date(2026, 11, 3, 11, 0);
const today = dateString(now);

describe("service chat assistant", () => {
  const data = defaultAssistantData(now);

  it("has about twelve approved answers and starts valid", () => {
    expect(data.faqs.length).toBe(12);
    expect(isAssistantData(data)).toBe(true);
    expect(isAssistantData({ version: 2 })).toBe(false);
  });

  it("answers the quick replies with their own approved answer", () => {
    for (const question of ["When are you open?", "Which areas do you cover?", "How do I book a visit?", "How can I pay?"]) {
      expect(matchFaq(question, data.faqs)?.question).toBe(question);
    }
  });

  it("matches simple phrases, preferring the longer match", () => {
    expect(matchFaq("my ac is not cooling at all", data.faqs)?.question).toMatch(/isn't cooling/);
    expect(matchFaq("what happens on a visit", data.faqs)?.question).toBe("What happens on a visit?");
    expect(matchFaq("do you take UPI", data.faqs)?.question).toBe("How can I pay?");
  });

  it("matches whole words only", () => {
    // "pay" must not match inside "repayment", "open" not inside "opener".
    expect(matchFaq("repayment opener", data.faqs)).toBeNull();
  });

  it("hands over when asked for a person or when nothing matches", () => {
    expect(wantsPerson("Can I talk to a person?")).toBe(true);
    expect(replyTo("Talk to a person", data.faqs)).toEqual({ kind: "handover", reason: "asked" });
    expect(replyTo("Water is dripping from the indoor unit", data.faqs)).toEqual({ kind: "handover", reason: "no-match" });
  });

  it("stops answering once the chat is with the team", () => {
    let state = sendVisitorMessage(data, "How can I pay?", now);
    let chat = state.chats.find((item) => item.id === visitorChatId);
    expect(chat?.status).toBe("assistant");
    expect(chat?.messages.map((message) => message.from)).toEqual(["visitor", "assistant"]);

    state = sendVisitorMessage(state, "Something it can't answer", now);
    chat = state.chats.find((item) => item.id === visitorChatId);
    expect(chat?.status).toBe("team");
    expect(chat?.messages.at(-1)?.text).toContain(data.settings.handoverMessage);

    state = sendVisitorMessage(state, "When are you open?", now);
    chat = state.chats.find((item) => item.id === visitorChatId);
    expect(chat?.messages.at(-1)?.from).toBe("visitor");
  });

  it("ignores empty messages and keeps the visitor's chat first in the inbox", () => {
    expect(sendVisitorMessage(data, "   ", now)).toBe(data);
    const state = sendVisitorMessage(data, "hours?", now);
    expect(state.chats[0]?.id).toBe(visitorChatId);
  });

  it("lets the team reply from the inbox", () => {
    const state = sendTeamReply(data, "chat-2", "Yes, UPI works.", now);
    const chat = state.chats.find((item) => item.id === "chat-2");
    expect(chat?.status).toBe("team");
    expect(chat?.messages.at(-1)).toMatchObject({ from: "team", text: "Yes, UPI works." });
  });

  it("cleans up typed phrases", () => {
    expect(parsePhrases(" Warranty , guarantee,,warranty ")).toEqual(["warranty", "guarantee"]);
  });

  it("flags handed-over sample chats in the inbox", () => {
    expect(data.chats.filter((chat) => chat.status === "team").length).toBeGreaterThan(0);
  });
});

describe("lead pipeline", () => {
  const data = defaultCrmData(now);

  it("starts valid, with leads in every stage and follow-ups due", () => {
    expect(isCrmData(data)).toBe(true);
    expect(new Set(data.leads.map((lead) => lead.stage)).size).toBe(5);
    const statuses = data.leads.map((lead) => followUpStatus(lead, today));
    expect(statuses).toContain("overdue");
    expect(statuses).toContain("today");
    expect(statuses).toContain("upcoming");
  });

  it("numbers leads and labels them", () => {
    expect(leadLabel(4)).toBe("Lead 004");
    const { data: next, lead } = addLead(data, { name: "", need: "Fan repair", area: "North zone", source: "WhatsApp" }, now);
    expect(lead.number).toBe(9);
    expect(lead.name).toBe("Customer 9");
    expect(lead.stage).toBe("new");
    expect(lead.followUp?.due).toBe(addDays(today, data.settings.reminderDays));
    expect(next.nextNumber).toBe(10);
    expect(next.activity[0]?.text).toContain("Lead 009");
  });

  it("moves leads with buttons in both directions and logs it", () => {
    expect(nextStage("new")).toBe("contacted");
    expect(nextStage("visit")).toBe("won");
    expect(nextStage("won")).toBeNull();
    expect(previousStage("contacted")).toBe("new");
    expect(previousStage("lost")).toBe("new");
    const moved = moveLead(data, "lead-1", "contacted", now);
    expect(moved.leads.find((lead) => lead.id === "lead-1")?.stage).toBe("contacted");
    expect(moved.activity[0]?.text).toBe("Lead 001 moved from New to Contacted.");
  });

  it("clears the follow-up when a lead is won or lost", () => {
    const won = moveLead(data, "lead-5", "won", now);
    const lead = won.leads.find((item) => item.id === "lead-5");
    expect(lead && followUpStatus(lead, today)).toBe("done");
  });

  it("marks follow-ups done and lists the rest overdue first", () => {
    const pending = pendingFollowUps(data, today);
    expect(pending[0]?.status).toBe("overdue");
    const done = completeFollowUp(data, pending[0]?.lead.id ?? "", now);
    expect(pendingFollowUps(done, today)).toHaveLength(pending.length - 1);
  });

  it("keeps settings sensible", () => {
    const saved = updateSettings(
      data,
      { stageNames: { ...data.settings.stageNames, new: "  " }, sources: ["", "Website form", "Website form"], reminderDays: 99 },
      now
    );
    expect(saved.settings.stageNames.new).toBe("New");
    expect(saved.settings.sources).toEqual(["Website form"]);
    expect(saved.settings.reminderDays).toBe(30);
  });

  it("unassigns leads when a team member is removed", () => {
    const removed = removeMember(data, "member-2", now);
    expect(removed.leads.some((lead) => lead.assignee === "member-2")).toBe(false);
  });
});

describe("enquiry workflow", () => {
  const crm = defaultCrmData(now);
  const rules = defaultWorkflowData(now).rules;

  it("captures, qualifies, adds to the CRM and schedules a follow-up", () => {
    const { run, crm: next } = runWorkflow({ name: "", need: "AC not cooling", area: "North zone", urgency: "today" }, rules, crm, now);
    expect(run.steps.map((step) => [step.id, step.status])).toEqual([
      ["capture", "done"],
      ["qualify", "done"],
      ["crm", "done"],
      ["follow-up", "done"]
    ]);
    expect(run.outcome).toBe("added");
    const lead = next.leads[0];
    expect(lead?.number).toBe(run.leadNumber);
    expect(lead?.source).toBe("Website form");
    expect(lead?.assignee).toBe("member-2");
    expect(lead?.followUp).toMatchObject({ due: today, note: "Call back within 2 hours" });
    expect(next.activity[0]?.text).toContain("Added by the enquiry workflow");
  });

  it("uses the follow-up delay for less urgent enquiries", () => {
    const week = runWorkflow({ name: "A", need: "Tap leak", area: "East zone", urgency: "this-week" }, rules, crm, now);
    expect(week.crm.leads[0]?.followUp?.due).toBe(addDays(today, rules.followUpDays));
    const asking = runWorkflow({ name: "A", need: "Tap leak", area: "East zone", urgency: "just-asking" }, rules, crm, now);
    expect(asking.crm.leads[0]?.followUp?.due).toBe(addDays(today, rules.slowFollowUpDays));
  });

  it("stops at qualification for an area that isn't served", () => {
    const { run, crm: next } = runWorkflow({ name: "", need: "Fan repair", area: "West zone", urgency: "today" }, rules, crm, now);
    expect(run.outcome).toBe("declined");
    expect(run.steps.map((step) => step.status)).toEqual(["done", "stopped", "skipped", "skipped"]);
    expect(next).toBe(crm);
  });

  it("keeps rules in range and starts valid", () => {
    const cleaned = cleanRules({ ...defaultRules, urgentCallbackHours: 0, followUpDays: 99, servedAreas: ["Nowhere", "North zone"] });
    expect(cleaned.urgentCallbackHours).toBe(1);
    expect(cleaned.followUpDays).toBe(14);
    expect(cleaned.servedAreas).toEqual(["North zone"]);
    expect(isWorkflowData(defaultWorkflowData(now))).toBe(true);
  });
});
