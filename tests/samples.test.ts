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
import {
  cancelCampaign,
  canSendText,
  checkApprovals,
  conversationFor,
  createCampaign,
  createPosts,
  daysLeft,
  defaultSocialData,
  deleteComment,
  deleteTemplate,
  findRule,
  grantFacebookPermissions,
  isReplyDue,
  isSocialData,
  isTemplateName,
  lastMessage,
  missingPermissions,
  monthGrid,
  postProblem,
  publishDue,
  receiveComment,
  receiveCustomerMessage,
  replyToComment,
  ruleMatches,
  runWhatsAppChecks,
  type SocialData,
  saveRule,
  saveTemplate,
  sendDirect,
  sendReply,
  sendTemplateInChat,
  setConnected,
  setFlowStatus
} from "@/lib/samples/social";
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

describe("SyncNine social inbox", () => {
  const data = defaultSocialData(now);
  const chat = (state: SocialData, id: string) => state.conversations.find((item) => item.id === id) ?? null;
  const rule = (id: string) => {
    const found = data.rules.find((item) => item.id === id);
    if (!found) throw new Error(`No ${id}`);
    return found;
  };

  it("starts valid, with chats on every channel", () => {
    expect(isSocialData(data)).toBe(true);
    expect(isSocialData({ ...data, version: 2 })).toBe(false);
    expect(new Set(data.conversations.map((item) => item.channel))).toEqual(new Set(["whatsapp", "instagram", "facebook"]));
  });

  it("allows free text on WhatsApp only within 24 hours of the customer's last message", () => {
    expect(canSendText(chat(data, "chat-4"), now)).toBe(true);
    expect(canSendText(chat(data, "chat-5"), now)).toBe(false);
    expect(sendReply(data, "chat-5", "Hello again", now).error).toMatch(/only a template/);
    const sent = sendTemplateInChat(data, "chat-5", "template-1", now);
    expect(sent.error).toBeUndefined();
    const updated = chat(sent.data, "chat-5");
    expect(updated && lastMessage(updated)?.note).toBe("Template visit_reminder");
  });

  it("marks open chats as reply due once they wait past the reply time", () => {
    const due = (id: string) => {
      const item = chat(data, id);
      return item ? isReplyDue(item, data.settings, now) : null;
    };
    expect(due("chat-2")).toBe(true);
    expect(due("chat-1")).toBe(false);
    expect(due("chat-3")).toBe(false);
  });

  it("matches whole words and lets the highest priority rule win", () => {
    expect(ruleMatches(rule("rule-1"), "Can I book a visit?")).toBe(true);
    expect(ruleMatches(rule("rule-1"), "I need a bookshelf")).toBe(false);
    expect(ruleMatches({ ...rule("rule-1"), match: "exact" }, "Book!")).toBe(true);
    expect(ruleMatches({ ...rule("rule-1"), match: "exact" }, "book now")).toBe(false);
    expect(findRule(data, "whatsapp", "message", "Is the AC open for booking?")?.id).toBe("rule-1");
    expect(findRule(data, "whatsapp", "message", "hello")).toBeNull();
  });

  it("replies with a rule, or with the away message outside opening hours", () => {
    const open = receiveCustomerMessage(data, "whatsapp", "contact-6", "What are your hours?", now);
    expect(open.rule?.id).toBe("rule-2");
    expect(open.replied).toBe(true);
    expect(open.away).toBe(false);
    const started = chat(open.data, open.conversationId);
    expect(started?.contactId).toBe("contact-6");
    expect(started?.messages.map((item) => item.from)).toEqual(["customer", "auto"]);

    const sunday = new Date(2026, 11, 6, 11, 0);
    const closed = receiveCustomerMessage(data, "whatsapp", "contact-6", "Thanks", sunday);
    expect(closed.rule).toBeNull();
    expect(closed.away).toBe(true);
    const away = chat(closed.data, closed.conversationId);
    expect(away && lastMessage(away)?.text).toBe(data.settings.awayText);
  });

  it("holds a flow rule's reply until the flow is published, and logs why", () => {
    const retired = setFlowStatus(data, "flow-1", "retired", now);
    const result = receiveCustomerMessage(retired, "whatsapp", "contact-6", "I want to book", now);
    expect(result.rule?.id).toBe("rule-1");
    expect(result.replied).toBe(false);
    expect(result.data.log.find((entry) => entry.level === "error")?.text).toMatch(/Rule Booking matched Customer 6's message/);
    // They still asked, so they're still a lead.
    expect(result.leadId).not.toBe("");
  });

  it("never sends templates to opted-out contacts, and skips them in campaigns", () => {
    const optedOut = sendDirect(data, { contactId: "contact-9", mode: "template", templateId: "template-1", text: "" }, now);
    expect(optedOut.error).toMatch(/opted out/);
    const strict = { ...data, settings: { ...data.settings, optInOnly: true } };
    expect(sendDirect(strict, { contactId: "contact-6", mode: "template", templateId: "template-1", text: "" }, now).error).toMatch(
      /hasn't opted in/
    );

    const sent = createCampaign(data, { name: "Check-up", templateId: "template-1", audience: "all", sendAt: null }, now);
    expect(sent.data.campaigns[0]).toMatchObject({ status: "completed", sent: 9, skipped: 1 });
    expect(createCampaign(data, { name: "Rain", templateId: "template-6", audience: "all", sendAt: null }, now).error).toMatch(
      /until its template is approved/
    );

    const tomorrow = new Date(now.getTime() + 86_400_000).toISOString();
    const scheduled = createCampaign(data, { name: "Later", templateId: "template-1", audience: "AC service", sendAt: tomorrow }, now);
    const campaign = scheduled.data.campaigns[0];
    expect(campaign?.status).toBe("scheduled");
    expect(cancelCampaign(scheduled.data, campaign?.id ?? "", now).campaigns[0]?.status).toBe("draft");
  });

  it("sends new templates for approval and keeps names valid", () => {
    expect(isTemplateName("visit_reminder")).toBe(true);
    expect(isTemplateName("Visit reminder")).toBe(false);
    expect(isTemplateName("ab")).toBe(false);
    const input = { name: "rain_check", category: "utility", language: "English", body: "Hi {{1}}, rain is on the way." };
    expect(saveTemplate(data, { ...input, name: "visit_reminder" }, now).error).toMatch(/already/);
    const saved = saveTemplate(data, input, now);
    expect(saved.data.templates[0]).toMatchObject({ name: "rain_check", status: "waiting" });
    const approved = checkApprovals(saved.data, now).data;
    expect(approved.templates.filter((template) => template.status === "waiting")).toEqual([]);

    const withRule = saveRule(
      data,
      {
        channel: "whatsapp",
        trigger: "message",
        name: "Reminder",
        keywords: "remind, reminder",
        match: "contains",
        priority: 1,
        action: "template",
        reply: "",
        templateId: "template-1",
        flowId: "",
        postId: "",
        active: true
      },
      now
    );
    expect(withRule.rules[0]?.keywords).toEqual(["remind", "reminder"]);
    expect(deleteTemplate(withRule, "template-1", now).error).toMatch(/Change the rule first/);
  });

  it("replies to comments in public or private, and needs Facebook's comment permission", () => {
    const reply = replyToComment(data, "post-1", "c-3", "Yes, we service window ACs too.", true, now);
    expect(conversationFor(reply.data, "instagram", "contact-6")?.messages.at(-1)?.note).toBe("Private reply to a comment");
    const comment = reply.data.posts.find((post) => post.id === "post-1")?.comments.find((item) => item.id === "c-3");
    expect(comment?.replies).toHaveLength(1);

    const permissions = { ...data.accounts.facebook.permissions, "Reply to, hide and delete comments": false };
    const refused = { ...data, accounts: { ...data.accounts, facebook: { ...data.accounts.facebook, permissions } } };
    expect(deleteComment(refused, "post-5", "c-7", now).error).toMatch(/permission is missing/);
    const removed = deleteComment(data, "post-5", "c-7", now).data;
    expect(removed.posts.find((post) => post.id === "post-5")?.comments.map((item) => item.id)).toEqual(["c-6"]);
  });

  it("answers comments with comment rules, scoped to a post when one is set", () => {
    const scoped = receiveComment(data, "post-2", "contact-8", "Nice one", now);
    expect(scoped.rule?.id).toBe("rule-6");
    expect(scoped.replied).toBe(true);
    expect(receiveComment(data, "post-1", "contact-8", "Nice one", now).rule).toBeNull();
    const privately = receiveComment(data, "post-1", "contact-8", "Is a slot available?", now);
    expect(privately.rule?.id).toBe("rule-5");
    expect(privately.conversationId).not.toBe("");
  });

  it("posts to both accounts at once and says what failed", () => {
    const input = { caption: "Monsoon check-ups are open.", type: "photo" as const, targets: ["instagram" as const, "facebook" as const] };
    const first = createPosts(data, { ...input, sendAt: null }, now);
    expect(first.data.posts.slice(0, 2).map((post) => [post.channel, post.status])).toEqual([
      ["instagram", "published"],
      ["facebook", "failed"]
    ]);
    expect(first.error).toMatch(/Facebook/);

    const granted = grantFacebookPermissions(data, now);
    const second = createPosts(granted, { ...input, sendAt: null }, now);
    expect(second.error).toBeUndefined();
    expect(second.note).toBe("Posted to 2 accounts.");
    expect(postProblem(granted, "instagram", "text")).toMatch(/photo or video/);
    expect(postProblem(granted, "facebook", "reel")).toMatch(/Instagram only/);
    const past = new Date(now.getTime() - 60_000).toISOString();
    expect(createPosts(granted, { ...input, sendAt: past }, now).error).toMatch(/future/);
  });

  it("publishes scheduled posts when their time comes", () => {
    const later = new Date(now.getTime() + 7 * 86_400_000);
    const posts = publishDue(data, later).posts;
    expect(posts.find((post) => post.id === "post-3")?.status).toBe("published");
    expect(posts.find((post) => post.id === "post-6")?.status).toBe("failed");
  });

  it("lays out six weeks from the Sunday before the 1st", () => {
    const grid = monthGrid(2026, 11);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe("2026-11-29");
    expect(grid).toContain(today);
  });

  it("renews Instagram for 60 days and lists missing Facebook permissions", () => {
    expect(daysLeft(data.accounts.instagram.expires, now)).toBe(5);
    expect(daysLeft(setConnected(data, "instagram", true, now).accounts.instagram.expires, now)).toBe(60);
    expect(missingPermissions(data)).toEqual(["Publish posts"]);
    expect(missingPermissions(grantFacebookPermissions(data, now))).toEqual([]);
  });

  it("lists connection checks with the most serious first", () => {
    const order = ["failed", "warning", "passed", "skipped"];
    const ranks = runWhatsAppChecks(data).map((check) => order.indexOf(check.status));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const empty = { ...data, settings: { ...data.settings, awayText: "" } };
    expect(runWhatsAppChecks(empty)[0]).toMatchObject({ id: "away", status: "failed" });
  });
});
