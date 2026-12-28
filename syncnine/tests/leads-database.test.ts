import { beforeAll, describe, expect, it } from "vitest";
import type { Row } from "@/lib/db/engine";
import { shiftDate } from "@/lib/leads";
import { admin, agent, owner, testWorkspace } from "./support/workspace";

type Saved = { id: string; created: boolean; assignee: string | null } | null;

const db = testWorkspace();
const { server } = db;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const refused = "42501";

async function capture(lead: Row): Promise<Saved> {
  const { data, error } = await server.rpc("capture_lead", { p_lead: lead });
  expect(error).toBeNull();
  return data;
}

const lead = (id: string | undefined) => db.row("leads", id);
const isLead = (contact: string) => db.row("contacts", contact).is_lead;
const change = (id: string | undefined, values: Row, as = db.agent) =>
  as.from("leads").update(values).eq("id", id).select("id");

async function person(external: string, name = "") {
  const { data } = await server.rpc("ensure_conversation", {
    p_channel: "whatsapp",
    p_external_id: external,
    p_name: name,
    p_username: ""
  });
  return { contact: String(data[0].contact_id), chat: String(data[0].conversation_id) };
}

describe("saving leads", () => {
  it("keeps one open lead per person, with a follow-up date, and updates it when they ask again", async () => {
    const { contact } = await person("919800000001", "Customer 1");
    const first = await capture({ source: "keyword", contact_id: contact, detail: "Price question", need: "price?" });
    expect(first?.created).toBe(true);
    expect(isLead(contact)).toBe(true);
    expect(lead(first?.id)).toMatchObject({
      name: "Customer 1",
      phone: "919800000001",
      channel: "whatsapp",
      source: "keyword",
      stage: "new",
      enquiries: 1,
      assignee: null,
      follow_up_on: shiftDate(today, 1)
    });

    // Straight after: the same enquiry, so nothing is counted twice.
    const quick = await capture({ source: "keyword", contact_id: contact, detail: "Price question", need: "and book" });
    expect(quick).toMatchObject({ id: first?.id, created: false });
    expect(lead(first?.id)).toMatchObject({ need: "and book", enquiries: 1 });

    // Later: it counts, a follow-up planned for next week moves closer, and the first source stays.
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    await change(first?.id, { last_enquiry_at: twoDaysAgo, follow_up_on: shiftDate(today, 7) }, server);
    const again = await capture({
      source: "form",
      contact_id: contact,
      detail: "Booking",
      need: "Service: Haircut",
      answers: { Service: "Haircut" }
    });
    expect(again).toMatchObject({ id: first?.id, created: false });
    expect(lead(first?.id)).toMatchObject({
      source: "keyword",
      enquiries: 2,
      answers: { Service: "Haircut" },
      follow_up_on: shiftDate(today, 1)
    });
    const events = await db.agent.from("lead_events").select("kind, body").eq("lead_id", first?.id).order("id");
    expect(events.data).toEqual([
      { kind: "created", body: "Price question" },
      { kind: "enquiry", body: "Booking: Service: Haircut" }
    ]);
  });

  it("leaves an overdue follow-up overdue", async () => {
    const { contact } = await person("919800000002");
    const saved = await capture({ source: "keyword", contact_id: contact });
    await change(saved?.id, { follow_up_on: shiftDate(today, -3) }, server);
    await capture({ source: "form", contact_id: contact });
    expect(lead(saved?.id).follow_up_on).toBe(shiftDate(today, -3));
  });

  it("starts a new lead once the last one is won or lost", async () => {
    const { contact } = await person("919800000003");
    const first = await capture({ source: "keyword", contact_id: contact });
    await change(first?.id, { stage: "won" });
    expect(isLead(contact)).toBe(false);
    expect(lead(first?.id).follow_up_on).toBeNull();
    expect(lead(first?.id).closed_at).not.toBeNull();
    const second = await capture({ source: "keyword", contact_id: contact });
    expect(second?.created).toBe(true);
    expect(second?.id).not.toBe(first?.id);
    // The old one can't be opened again beside it, and the try leaves nothing behind.
    const before = db.engine.find("lead_events").length;
    expect((await change(first?.id, { stage: "new" })).error?.code).toBe("23505");
    expect(db.engine.find("lead_events")).toHaveLength(before);
    expect(lead(first?.id).stage).toBe("won");
  });

  it("knows lead links by their code, and ignores unknown or switched-off ones", async () => {
    const { contact } = await person("919800000004");
    const made = await db.admin.from("lead_links").insert([
      { name: "Instagram bio", code: "K7P2M", message: "Hi", created_by: admin },
      { name: "Old poster", code: "ZZZZ2", message: "Hi", created_by: admin }
    ]);
    expect(made.error).toBeNull();
    expect((await db.admin.from("lead_links").update({ active: false }).eq("code", "ZZZZ2")).error).toBeNull();
    expect(await capture({ source: "link", contact_id: contact, link_code: "ZZZZ2" })).toBeNull();
    expect(await capture({ source: "link", contact_id: contact, link_code: "NOPE9" })).toBeNull();
    expect(isLead(contact)).toBe(false);
    const saved = await capture({ source: "link", contact_id: contact, link_code: "k7p2m" });
    expect(lead(saved?.id)).toMatchObject({ source: "link", source_detail: "Instagram bio" });
    // Deleting the link keeps the lead and what it said.
    await db.admin.from("lead_links").delete().eq("code", "K7P2M");
    expect(lead(saved?.id)).toMatchObject({ link_id: null, source_detail: "Instagram bio" });
    // A code is letters and digits only.
    const odd = await db.admin.from("lead_links").insert({ name: "X", code: "a b", message: "Hi", created_by: admin });
    expect(odd.error?.code).toBe("23514");
  });

  it("saves the ad someone tapped", async () => {
    const { contact } = await person("919800000005");
    const ad = { id: "120", url: "https://fb.me/x", headline: "Winter offer" };
    const saved = await capture({ source: "ad", contact_id: contact, detail: "Winter offer", ad });
    expect(lead(saved?.id)).toMatchObject({ source: "ad", ad });
  });

  it("makes a lead from a comment without opening an empty chat", async () => {
    const saved = await capture({
      source: "keyword",
      channel: "instagram",
      external_id: "17840001",
      username: "customer6",
      need: "price"
    });
    const row = lead(saved?.id);
    expect(row).toMatchObject({ channel: "instagram", username: "customer6", phone: "" });
    expect(db.engine.find("conversations", "contact_id = ?", [row.contact_id])).toHaveLength(0);
  });

  it("joins someone added by hand to their chat when they write in", async () => {
    const byHand = await capture({ source: "manual", phone: "919800000007", name: "Lead 007", detail: "Phone call" });
    expect(lead(byHand?.id)).toMatchObject({ contact_id: null, name: "Lead 007", source_detail: "Phone call" });
    const { contact } = await person("919800000007", "Customer 7");
    const wrote = await capture({ source: "keyword", contact_id: contact, need: "book" });
    expect(wrote).toMatchObject({ id: byHand?.id, created: false });
    expect(lead(byHand?.id)).toMatchObject({ contact_id: contact, name: "Lead 007", channel: "whatsapp" });
    expect(isLead(contact)).toBe(true);
    // And the other way round: adding a number that already has an open lead updates it.
    const twice = await capture({ source: "manual", phone: "919800000007", detail: "Walk-in" });
    expect(twice).toMatchObject({ id: byHand?.id, created: false });
  });

  it("keeps two people without a number or a chat apart", async () => {
    const one = await capture({ source: "manual", name: "Lead 008" });
    const two = await capture({ source: "manual", name: "Lead 009" });
    expect(two).toMatchObject({ created: true });
    expect(two?.id).not.toBe(one?.id);
  });

  it("changes nothing when a chat with an open lead is marked again", async () => {
    const { contact } = await person("919800000008");
    const saved = await capture({ source: "chat", contact_id: contact, actor: agent });
    const before = lead(saved?.id);
    expect(await capture({ source: "chat", contact_id: contact, actor: agent })).toMatchObject({ created: false });
    expect(lead(saved?.id)).toEqual(before);
  });

  it("turns away what isn't a lead, saving nothing", async () => {
    const count = db.engine.find("leads").length;
    expect((await server.rpc("capture_lead", { p_lead: { source: "magic" } })).error?.code).toBe("23514");
    expect((await server.rpc("capture_lead", { p_lead: { source: "manual", phone: "12" } })).error?.code).toBe("23514");
    expect((await server.rpc("capture_lead", {})).error?.code).toBe("22P02");
    expect(db.engine.find("leads")).toHaveLength(count);
  });
});

describe("assigning", () => {
  const settings = async (values: Row) =>
    expect((await db.admin.from("settings").update(values).eq("id", true)).error).toBeNull();
  const start = { lead_assign: "turns", lead_assignee: null, lead_turns: [] };

  it("gives new leads to the chosen person, unless someone already handles the chat", async () => {
    await settings({ lead_assign: "person", lead_assignee: admin });
    const one = await person("919800000011");
    expect((await capture({ source: "keyword", contact_id: one.contact }))?.assignee).toBe(admin);
    const two = await person("919800000012");
    await db.agent.from("conversations").update({ assignee: agent }).eq("id", two.chat);
    expect((await capture({ source: "keyword", contact_id: two.contact }))?.assignee).toBe(agent);
    const three = await person("919800000013");
    expect((await capture({ source: "manual", phone: "919800000013", assignee: "" }))?.assignee).toBeNull();
    expect(isLead(three.contact)).toBe(true);
  });

  it("takes turns through the whole team, or only the people chosen", async () => {
    await settings(start);
    const next = async (number: string) => {
      const { contact } = await person(number);
      return (await capture({ source: "keyword", contact_id: contact }))?.assignee;
    };
    const turns = async (...numbers: number[]) => {
      const people: unknown[] = [];
      for (const number of numbers) people.push(await next(`9198000000${number}`));
      return people;
    };
    expect(await turns(21, 22, 23, 24)).toEqual([owner, admin, agent, owner]);
    await settings({ lead_turns: [admin, agent] });
    expect(await turns(25, 26, 27)).toEqual([admin, agent, admin]);
    await settings({ ...start, lead_assign: "nobody" });
  });

  it("sets no follow-up date when the setting is empty", async () => {
    await settings({ lead_follow_up_days: null });
    const { contact } = await person("919800000031");
    expect(lead((await capture({ source: "keyword", contact_id: contact }))?.id).follow_up_on).toBeNull();
    await settings({ lead_follow_up_days: 1 });
  });
});

describe("who may do what", () => {
  let id = "";
  beforeAll(async () => {
    const { contact } = await person("919800000041", "Customer 41");
    id = (await capture({ source: "keyword", contact_id: contact }))?.id ?? "";
  });

  it("agents work on leads and add notes, but can't add, delete or change settings", async () => {
    const { agent: me } = db;
    expect((await me.from("leads").select("id").eq("id", id)).data).toHaveLength(1);
    const moved = { stage: "contacted", assignee: agent, follow_up_on: "2030-01-05", need: "Two people" };
    expect((await change(id, moved)).data).toHaveLength(1);
    expect((await change(id, { source: "ad" })).error?.code).toBe(refused);
    expect((await change(id, { enquiries: 9 })).error?.code).toBe(refused);
    expect((await me.from("leads").insert({ source: "manual" })).error?.code).toBe(refused);
    expect((await me.from("leads").delete().eq("id", id).select("id")).data).toEqual([]);
    const note = (kind: string, actor: string) =>
      me.from("lead_events").insert({ lead_id: id, kind, body: "Called back", actor });
    expect((await note("note", agent)).error).toBeNull();
    expect((await note("note", owner)).error?.code).toBe(refused);
    expect((await note("stage", agent)).error?.code).toBe(refused);
    expect((await me.from("lead_events").delete().eq("lead_id", id)).error?.code).toBe(refused);
    expect((await me.from("lead_links").insert({ name: "X", code: "ABCD2", message: "Hi" })).error?.code).toBe(refused);
    const turns = me.from("settings").update({ lead_assign: "turns" }).eq("id", true).select("id");
    expect((await turns).data).toEqual([]);
    expect((await me.rpc("capture_lead", {})).error?.code).toBe(refused);

    const events = await me.from("lead_events").select("kind, stage, body, actor").eq("lead_id", id).order("id");
    expect(events.data).toEqual([
      { kind: "created", stage: null, body: "", actor: null },
      { kind: "stage", stage: "contacted", body: "", actor: agent },
      { kind: "assigned", stage: null, body: "Agent", actor: agent },
      { kind: "follow_up", stage: null, body: "2030-01-05", actor: agent },
      { kind: "note", stage: null, body: "Called back", actor: agent }
    ]);
  });

  it("needs a reason to lose a lead, and drops it when the lead opens again", async () => {
    const without = await change(id, { stage: "lost" });
    expect(without.error).toMatchObject({
      code: "23514",
      message: expect.stringContaining("leads_lost_needs_a_reason")
    });
    expect((await change(id, { stage: "lost", lost_reason: "Too far" })).error).toBeNull();
    expect((await change(id, { stage: "contacted" })).error).toBeNull();
    expect(lead(id)).toMatchObject({ stage: "contacted", lost_reason: "", closed_at: null });
  });

  it("only owners and admins delete leads, with their history", async () => {
    const contact = lead(id).contact_id;
    expect((await db.admin.from("leads").delete().eq("id", id).select("id")).data).toHaveLength(1);
    expect(db.engine.find("lead_events", "lead_id = ?", [id])).toHaveLength(0);
    expect(isLead(contact)).toBe(false);
  });

  it("keeps a lead when the person it was assigned to leaves the team", async () => {
    const { contact } = await person("919800000051");
    const saved = await capture({ source: "keyword", contact_id: contact, assignee: agent });
    expect((await server.rpc("remove_account", { user_id: agent })).data).toBe("agent@example.com");
    expect(lead(saved?.id).assignee).toBeNull();
    const events = await server.from("lead_events").select("kind, body, actor").eq("lead_id", saved?.id).order("id");
    expect(events.data?.at(-1)).toEqual({ kind: "assigned", body: "", actor: null });
    expect(db.engine.find("staff", "user_id = ?", [agent])).toHaveLength(0);
    expect(db.engine.find("accounts", "user_id = ?", [agent])).toHaveLength(0);
  });
});
