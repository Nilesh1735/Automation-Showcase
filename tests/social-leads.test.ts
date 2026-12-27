import { describe, expect, it } from "vitest";
import { addDays, dateString } from "@/lib/samples/common";
import {
  answerInvite,
  channelNames,
  collaboratorAnswers,
  completeSession,
  createPosts,
  defaultSocialData,
  isSocialData,
  type LeadWay,
  leadArrives,
  leadWays,
  markChatAsLead,
  receiveComment,
  receiveCustomerMessage,
  removeMember,
  type SocialData,
  sendFlow,
  toggleRule
} from "@/lib/samples/social";
import { atNames, readCollaborators } from "@/lib/samples/social-collabs";
import {
  addLeadByHand,
  addLeadLink,
  addLeadNote,
  assignLead,
  captureLead,
  deleteLead,
  findLeads,
  followUpState,
  type Lead,
  leadById,
  leadCounts,
  leadName,
  leadsCsv,
  linkMessage,
  moveLead,
  openLeadFor,
  saveLeadSettings,
  setFollowUp,
  toggleLeadLink
} from "@/lib/samples/social-leads";

const now = new Date(2026, 11, 3, 11, 0);
const later = new Date(now.getTime() + 60 * 60_000);
const today = dateString(now);
const data = defaultSocialData(now);
const everything = { search: "", stage: "" as const, source: "" as const, person: "" };

function lead(state: SocialData, contactId: string): Lead {
  const found = openLeadFor(state, contactId);
  if (!found) throw new Error(`No open lead for ${contactId}`);
  return found;
}

describe("SyncNine sample leads", () => {
  it("starts valid, with a lead in every stage and one per person", () => {
    expect(isSocialData(data)).toBe(true);
    expect(isSocialData({ ...data, leads: [{ ...data.leads[0], stage: "maybe" }] })).toBe(false);
    expect(isSocialData({ ...data, leadSettings: undefined })).toBe(false);
    expect(new Set(data.leads.map((item) => item.stage)).size).toBe(5);
    const people = data.leads.map((item) => item.contactId).filter(Boolean);
    expect(new Set(people).size).toBe(people.length);
  });

  it("takes a lead in every way listed, for someone who isn't one yet", () => {
    for (const way of Object.keys(leadWays) as LeadWay[]) {
      const result = leadArrives(data, way, "contact-7", now);
      expect(result.error, way).toBeUndefined();
      expect(result.note, way).toMatch(/^Customer 7 is a new lead, assigned to Team member \d\.$|^Customer 7 is a new lead/);
      const added = lead(result.data, "contact-7");
      expect(added.id).toBe(result.leadId);
      expect(added).toMatchObject({ stage: "new", enquiries: 1, followUpOn: addDays(today, 1) });
      expect(added.source).toBe(way === "comment" ? "keyword" : way);
      expect(isSocialData(result.data), way).toBe(true);
    }
  });

  it("saves the ad and drops a lead link's code from what they want", () => {
    const ad = receiveCustomerMessage(data, "whatsapp", "contact-7", "Is this still on?", now, "Monsoon check-up");
    expect(lead(ad.data, "contact-7")).toMatchObject({ source: "ad", sourceDetail: "Monsoon check-up" });
    const [link] = data.leadLinks;
    if (!link) throw new Error("No link");
    expect(linkMessage(link)).toBe("Hi, I'd like to book a visit. (Ref K7P2M)");
    const opened = receiveCustomerMessage(data, "whatsapp", "contact-7", `${linkMessage(link)} Tomorrow?`, now);
    expect(lead(opened.data, "contact-7")).toMatchObject({
      source: "link",
      sourceDetail: "Instagram bio",
      need: "Hi, I'd like to book a visit. Tomorrow?"
    });
    // Turned off, the link adds nobody. The booking rule still does.
    const off = receiveCustomerMessage(toggleLeadLink(data, link.id), "whatsapp", "contact-7", linkMessage(link), now);
    expect(lead(off.data, "contact-7").source).toBe("keyword");
  });

  it("saves leads only from rules that say so", () => {
    expect(receiveCustomerMessage(data, "whatsapp", "contact-7", "What are your hours?", now).leadId).toBe("");
    expect(receiveComment(data, "post-1", "contact-7", "Is a slot available?", now).leadId).not.toBe("");
    expect(receiveComment(data, "post-2", "contact-7", "Nice", now).leadId).toBe("");
    const paused = toggleRule(data, "rule-1", now);
    expect(leadArrives(paused, "keyword", "contact-7", now).error).toMatch(/Save as a lead/);
  });

  it("makes a lead from a booking form but not from feedback", () => {
    const sent = sendFlow(data, "flow-1", "contact-1", now).data;
    const filled = completeSession(sent, sent.sessions[0]?.id ?? "", now);
    expect(lead(filled, "contact-1").answers).toEqual({ "Service needed": "AC service", Area: "North zone", "Preferred day": "Tomorrow" });
    const feedback = {
      ...data,
      flows: data.flows.map((flow) => (flow.id === "flow-3" ? { ...flow, status: "published" as const } : flow))
    };
    const asked = sendFlow(feedback, "flow-3", "contact-1", now).data;
    expect(completeSession(asked, asked.sessions[0]?.id ?? "", now).leads).toEqual(asked.leads);
  });

  it("updates the open lead when someone asks again", () => {
    const before = lead(data, "contact-8");
    const again = captureLead(
      data,
      { contactId: "contact-8", source: "keyword", sourceDetail: "Area question", need: "And Sundays?" },
      now
    );
    expect(again.created).toBe(false);
    const after = lead(again.data, "contact-8");
    expect(after).toMatchObject({ id: before.id, need: "And Sundays?", enquiries: 2, stage: "contacted" });
    // Their follow-up was in three days. They're asking now, so it moves closer.
    expect(after.followUpOn).toBe(addDays(today, 1));
    const soon = captureLead(again.data, { contactId: "contact-8", source: "keyword", need: "Hello?" }, new Date(now.getTime() + 60_000));
    expect(lead(soon.data, "contact-8").enquiries).toBe(2);
    expect(again.data.leads).toHaveLength(data.leads.length);
  });

  it("gives leads to whoever has the chat, then as the settings say", () => {
    expect(lead(captureLead(data, { contactId: "contact-10", source: "keyword" }, now).data, "contact-10").assignee).toBe("member-2");
    const first = captureLead(data, { name: "A", source: "manual" }, now);
    const second = captureLead(first.data, { name: "B", source: "manual" }, now);
    const third = captureLead(second.data, { name: "C", source: "manual" }, now);
    expect(third.data.leads.slice(0, 3).map((item) => item.assignee)).toEqual(["member-1", "member-2", "member-1"]);
    const { stageNames } = data.leadSettings;
    const one = saveLeadSettings(data, { stageNames, assign: "person", assignee: "member-2", followUpDays: null }, now).data;
    expect(captureLead(one, { name: "D", source: "manual" }, now).data.leads[0]).toMatchObject({ assignee: "member-2", followUpOn: "" });
    expect(saveLeadSettings(data, { stageNames, assign: "person", assignee: "gone", followUpDays: 1 }, now).error).toMatch(/Choose/);
    const removed = removeMember(one, "member-2", now);
    expect(removed.leadSettings).toMatchObject({ assign: "nobody", assignee: "" });
    expect(removed.leads.some((item) => item.assignee === "member-2")).toBe(false);
  });

  it("adds someone by hand and marks a chat once", () => {
    expect(addLeadByHand(data, { name: " ", need: "", how: "Walk-in", followUpOn: "" }, now).error).toMatch(/name/);
    const added = addLeadByHand(
      data,
      { name: "Lead 009", need: "Fan repair", how: "Walk-in", assignee: "", followUpOn: "2026-12-09" },
      now
    ).data;
    expect(added.leads[0]).toMatchObject({ name: "Lead 009", sourceDetail: "Walk-in", assignee: "", followUpOn: "2026-12-09" });
    const marked = markChatAsLead(data, "chat-6", now).data;
    expect(lead(marked, "contact-6")).toMatchObject({ source: "chat", channel: "instagram", need: "Do you service window ACs too?" });
    expect(markChatAsLead(marked, "chat-6", later).data.leads).toHaveLength(marked.leads.length);
  });

  it("asks why a lead was lost, and clears the follow-up on won and lost leads", () => {
    expect(moveLead(data, "lead-3", "lost", "", now).error).toMatch(/why/);
    const lost = moveLead(data, "lead-3", "lost", "Too far", now).data;
    expect(leadById(lost, "lead-3")).toMatchObject({ stage: "lost", lostReason: "Too far", followUpOn: "" });
    expect(setFollowUp(lost, "lead-3", "2026-12-09", "", now).error).toMatch(/open leads/);
    const again = captureLead(lost, { contactId: "contact-5", source: "keyword", need: "Actually, yes" }, later);
    expect(again.created).toBe(true);
    expect(moveLead(again.data, "lead-3", "contacted", "", later).error).toMatch(/another open lead/);
    expect(leadById(moveLead(lost, "lead-3", "new", "", later).data, "lead-3")).toMatchObject({ lostReason: "", closedAt: "" });
  });

  it("keeps notes, assignments and follow-ups in the history", () => {
    let state = assignLead(data, "lead-1", "member-1", now);
    state = addLeadNote(state, "lead-1", "Call after 4 pm", now);
    state = setFollowUp(state, "lead-1", "2026-12-05", "Confirm", now).data;
    expect(leadById(state, "lead-1")?.history.map((event) => event.text)).toEqual([
      "Follow-up set for 5 Dec: Confirm",
      "Note: Call after 4 pm",
      "Assigned to Team member 1",
      "Came in: AC not cooling"
    ]);
    expect(setFollowUp(state, "lead-1", "2026-02-31", "", now).error).toMatch(/Check/);
    expect(leadById(deleteLead(state, "lead-1", now), "lead-1")).toBeNull();
  });

  it("counts, filters and sorts follow-ups", () => {
    // 3 December 2026 is a Thursday, and the oldest lead came in on that week's Monday.
    expect(leadCounts(data, now)).toEqual({ newThisWeek: 8, due: 3, wonThisMonth: 1 });
    expect(leadCounts(data, new Date(2026, 11, 7, 9, 0))).toEqual({ newThisWeek: 0, due: 6, wonThisMonth: 1 });
    expect(leadCounts(data, new Date(2027, 0, 1, 9, 0)).wonThisMonth).toBe(0);
    expect(followUpState(addDays(today, -1), today)).toBe("overdue");
    expect(followUpState("", today)).toBe("none");
    expect(findLeads(data, { ...everything, person: "nobody" }).map((item) => item.id)).toEqual(["lead-1", "lead-2"]);
    expect(findLeads(data, { ...everything, source: "manual" }).map((item) => leadName(data, item))).toEqual(["Lead 004"]);
    expect(findLeads(data, { ...everything, search: "geyser" }).map((item) => item.id)).toEqual(["lead-3"]);
  });

  it("downloads every lead with formulas neutralised", () => {
    const added = addLeadByHand(data, { name: "=1+1", need: 'Says "hi"', how: "Other", followUpOn: "" }, now).data;
    const rows = leadsCsv(added, channelNames).trim().split("\r\n");
    expect(rows).toHaveLength(added.leads.length + 1);
    expect(rows[1]).toContain(`"'=1+1"`);
    expect(rows[1]).toContain('"Says ""hi"""');
  });

  it("gives each new link its own code", () => {
    expect(addLeadLink(data, { name: "", message: "Hi" }, now).error).toMatch(/Write/);
    const added = addLeadLink(data, { name: "Van", message: "Hi" }, now).data.leadLinks[0];
    expect(added?.code).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
  });
});

describe("SyncNine sample brand collabs", () => {
  const input = { caption: "Made together.", type: "photo" as const, targets: ["instagram" as const], sendAt: null };

  it("reads usernames typed with @, as links or in capitals", () => {
    expect(readCollaborators("@Brand.One, https://www.instagram.com/brand_two/ brand.one").names).toEqual(["brand.one", "brand_two"]);
    expect(readCollaborators("not a name!").problem).toMatch(/isn't an Instagram username/);
    expect(readCollaborators("a, b, c, d").problem).toMatch(/up to 3/);
    expect(atNames(["a", "b", "c"])).toBe("@a, @b and @c");
  });

  it("invites collaborators on the Instagram post only, and not on stories", () => {
    const posted = createPosts(data, { ...input, collaborators: "@brand_one", paidPartnership: true }, now);
    expect(posted.note).toBe("Posted to 1 account. @brand_one invited.");
    const [post] = posted.data.posts;
    expect(post).toMatchObject({ collaborators: [{ username: "brand_one", answer: "waiting" }], paidPartnership: true });
    const both = createPosts(data, { ...input, targets: ["instagram", "facebook"], collaborators: "brand_one" }, now).data.posts;
    expect(both.slice(0, 2).map((item) => item.collaborators?.length ?? 0)).toEqual([1, 0]);
    expect(createPosts(data, { ...input, type: "story", collaborators: "brand_one" }, now).data.posts[0]?.collaborators).toBeUndefined();
    expect(createPosts(data, { ...input, collaborators: "no!" }, now).error).toMatch(/username/);
    const accepted = collaboratorAnswers(posted.data, post?.id ?? "", "brand_one", true, now);
    expect(accepted.posts[0]?.collaborators).toEqual([{ username: "brand_one", answer: "accepted" }]);
    expect(isSocialData(accepted)).toBe(true);
  });

  it("answers an invite once", () => {
    const accepted = answerInvite(data, "invite-1", true, now);
    expect(accepted.data.collabInvites[0]?.answer).toBe("accepted");
    expect(answerInvite(accepted.data, "invite-1", false, now).data).toBe(accepted.data);
  });
});
