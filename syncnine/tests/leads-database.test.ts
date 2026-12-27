import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shiftDate } from "@/lib/leads";
import { migratedDatabase } from "./support/database";
import { as, attempt } from "./support/roles";

const owner = "00000000-0000-4000-8000-000000000001";
const admin = "00000000-0000-4000-8000-000000000002";
const agent = "00000000-0000-4000-8000-000000000003";
const stranger = "00000000-0000-4000-8000-000000000004";

let db: PGlite;
let today = "";

type Saved = { id: string; created: boolean; assignee: string | null } | null;

const server = <T>(run: () => Promise<T>) => as(db, "service_role", null, run);

async function capture(lead: Record<string, unknown>): Promise<Saved> {
  const result = await server(() => attempt(db, "select public.capture_lead($1::jsonb) as r", [JSON.stringify(lead)]));
  expect(result.error).toBe("");
  return (result.rows[0]?.r as Saved) ?? null;
}

const dateOf = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? ""));

async function lead(id: string | undefined) {
  const { rows } = await attempt(db, "select * from public.leads where id = $1", [id]);
  return rows[0] ?? {};
}

async function person(external: string, name = "") {
  const { rows } = await server(() =>
    attempt(db, "select * from public.ensure_conversation('whatsapp', $1, $2, '')", [external, name])
  );
  return { contact: String(rows[0]?.contact_id), chat: String(rows[0]?.conversation_id) };
}

const isLead = async (contact: string) =>
  (await attempt(db, "select is_lead from public.contacts where id = $1", [contact])).rows[0]?.is_lead;

beforeAll(async () => {
  db = await migratedDatabase();
  await db.exec(`
    insert into auth.users (id) values ('${owner}'), ('${admin}'), ('${agent}'), ('${stranger}');
    insert into public.staff (user_id, name, role, created_at) values
      ('${owner}', 'Owner', 'owner', '2026-01-01'), ('${admin}', 'Admin', 'admin', '2026-01-02'),
      ('${agent}', 'Agent', 'agent', '2026-01-03');
  `);
  today = dateOf((await attempt(db, "select (now() at time zone 'Asia/Kolkata')::date as d")).rows[0]?.d);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("saving leads", () => {
  it("keeps one open lead per person, with a follow-up date, and updates it when they ask again", async () => {
    const { contact } = await person("919800000001", "Customer 1");
    const first = await capture({ source: "keyword", contact_id: contact, detail: "Price question", need: "price?" });
    expect(first?.created).toBe(true);
    expect(await isLead(contact)).toBe(true);
    const saved = await lead(first?.id);
    expect(saved).toMatchObject({
      name: "Customer 1",
      phone: "919800000001",
      channel: "whatsapp",
      source: "keyword",
      stage: "new",
      enquiries: 1,
      assignee: null
    });
    expect(dateOf(saved.follow_up_on)).toBe(shiftDate(today, 1));

    // Straight after: the same enquiry, so nothing is counted twice.
    const quick = await capture({ source: "keyword", contact_id: contact, detail: "Price question", need: "and book" });
    expect(quick).toMatchObject({ id: first?.id, created: false });
    expect(await lead(first?.id)).toMatchObject({ need: "and book", enquiries: 1 });

    // Later: it counts, a follow-up planned for next week moves closer, and the first source stays.
    await db.query(
      "update public.leads set last_enquiry_at = now() - interval '2 days', follow_up_on = $2::date where id = $1",
      [first?.id, shiftDate(today, 7)]
    );
    const again = await capture({
      source: "form",
      contact_id: contact,
      detail: "Booking",
      need: "Service: Haircut",
      answers: { Service: "Haircut" }
    });
    expect(again).toMatchObject({ id: first?.id, created: false });
    const updated = await lead(first?.id);
    expect(updated).toMatchObject({ source: "keyword", enquiries: 2, answers: { Service: "Haircut" } });
    expect(dateOf(updated.follow_up_on)).toBe(shiftDate(today, 1));
    const events = await attempt(db, "select kind, body from public.lead_events where lead_id = $1 order by id", [
      first?.id
    ]);
    expect(events.rows).toEqual([
      { kind: "created", body: "Price question" },
      { kind: "enquiry", body: "Booking: Service: Haircut" }
    ]);
  });

  it("leaves an overdue follow-up overdue", async () => {
    const { contact } = await person("919800000002");
    const saved = await capture({ source: "keyword", contact_id: contact });
    await db.query("update public.leads set follow_up_on = $2::date where id = $1", [saved?.id, shiftDate(today, -3)]);
    await capture({ source: "form", contact_id: contact });
    expect(dateOf((await lead(saved?.id)).follow_up_on)).toBe(shiftDate(today, -3));
  });

  it("starts a new lead once the last one is won or lost", async () => {
    const { contact } = await person("919800000003");
    const first = await capture({ source: "keyword", contact_id: contact });
    await as(db, "authenticated", agent, () =>
      attempt(db, "update public.leads set stage = 'won' where id = $1", [first?.id])
    );
    expect(await isLead(contact)).toBe(false);
    expect((await lead(first?.id)).follow_up_on).toBeNull();
    expect((await lead(first?.id)).closed_at).not.toBeNull();
    const second = await capture({ source: "keyword", contact_id: contact });
    expect(second?.created).toBe(true);
    expect(second?.id).not.toBe(first?.id);
    // The old one can't be opened again beside it.
    const reopened = await as(db, "authenticated", agent, () =>
      attempt(db, "update public.leads set stage = 'new' where id = $1", [first?.id])
    );
    expect(reopened.error).toContain("leads_one_open_idx");
  });

  it("knows lead links by their code, and ignores unknown or switched-off ones", async () => {
    const { contact } = await person("919800000004");
    await as(db, "authenticated", admin, async () => {
      const made = await attempt(
        db,
        "insert into public.lead_links (name, code, message, created_by) values ('Instagram bio', 'K7P2M', 'Hi', $1), ('Old poster', 'ZZZZ2', 'Hi', $1)",
        [admin]
      );
      expect(made.error).toBe("");
      await attempt(db, "update public.lead_links set active = false where code = 'ZZZZ2'");
    });
    expect(await capture({ source: "link", contact_id: contact, link_code: "ZZZZ2" })).toBeNull();
    expect(await capture({ source: "link", contact_id: contact, link_code: "NOPE9" })).toBeNull();
    expect(await isLead(contact)).toBe(false);
    const saved = await capture({ source: "link", contact_id: contact, link_code: "k7p2m" });
    expect(await lead(saved?.id)).toMatchObject({ source: "link", source_detail: "Instagram bio" });
    // Deleting the link keeps the lead and what it said.
    await as(db, "authenticated", admin, () => attempt(db, "delete from public.lead_links where code = 'K7P2M'"));
    expect(await lead(saved?.id)).toMatchObject({ link_id: null, source_detail: "Instagram bio" });
  });

  it("saves the ad someone tapped", async () => {
    const { contact } = await person("919800000005");
    const ad = { id: "120", url: "https://fb.me/x", headline: "Winter offer" };
    const saved = await capture({ source: "ad", contact_id: contact, detail: "Winter offer", ad });
    expect(await lead(saved?.id)).toMatchObject({ source: "ad", ad });
  });

  it("makes a lead from a comment without opening an empty chat", async () => {
    const saved = await capture({
      source: "keyword",
      channel: "instagram",
      external_id: "17840001",
      username: "customer6",
      need: "price"
    });
    const row = await lead(saved?.id);
    expect(row).toMatchObject({ channel: "instagram", username: "customer6", phone: "" });
    const chats = await attempt(db, "select id from public.conversations where contact_id = $1", [row.contact_id]);
    expect(chats.rows).toHaveLength(0);
  });

  it("joins someone added by hand to their chat when they write in", async () => {
    const byHand = await capture({ source: "manual", phone: "919800000007", name: "Lead 007", detail: "Phone call" });
    expect(await lead(byHand?.id)).toMatchObject({ contact_id: null, name: "Lead 007", source_detail: "Phone call" });
    const { contact } = await person("919800000007", "Customer 7");
    const wrote = await capture({ source: "keyword", contact_id: contact, need: "book" });
    expect(wrote).toMatchObject({ id: byHand?.id, created: false });
    expect(await lead(byHand?.id)).toMatchObject({ contact_id: contact, name: "Lead 007", channel: "whatsapp" });
    expect(await isLead(contact)).toBe(true);
    // And the other way round: adding a number that already has an open lead updates it.
    const twice = await capture({ source: "manual", phone: "919800000007", detail: "Walk-in" });
    expect(twice).toMatchObject({ id: byHand?.id, created: false });
  });

  it("changes nothing when a chat with an open lead is marked again", async () => {
    const { contact } = await person("919800000008");
    const saved = await capture({ source: "chat", contact_id: contact, actor: agent });
    const before = await lead(saved?.id);
    expect(await capture({ source: "chat", contact_id: contact, actor: agent })).toMatchObject({ created: false });
    expect(await lead(saved?.id)).toEqual(before);
  });
});

describe("assigning", () => {
  const settings = (change: string) => db.exec(`update public.settings set ${change}`);

  it("gives new leads to the chosen person, unless someone already handles the chat", async () => {
    await settings(`lead_assign = 'person', lead_assignee = '${admin}'`);
    const one = await person("919800000011");
    expect((await capture({ source: "keyword", contact_id: one.contact }))?.assignee).toBe(admin);
    const two = await person("919800000012");
    await db.query("update public.conversations set assignee = $2 where id = $1", [two.chat, agent]);
    expect((await capture({ source: "keyword", contact_id: two.contact }))?.assignee).toBe(agent);
    const three = await person("919800000013");
    expect((await capture({ source: "manual", phone: "919800000013", assignee: "" }))?.assignee).toBeNull();
    expect(await isLead(three.contact)).toBe(true);
  });

  it("takes turns through the whole team, or only the people chosen", async () => {
    await settings("lead_assign = 'turns', lead_assignee = null, lead_turns = '{}', lead_last_assignee = null");
    const next = async (number: string) => {
      const { contact } = await person(number);
      return (await capture({ source: "keyword", contact_id: contact }))?.assignee;
    };
    expect([await next("919800000021"), await next("919800000022"), await next("919800000023")]).toEqual([
      owner,
      admin,
      agent
    ]);
    expect(await next("919800000024")).toBe(owner);
    await settings(`lead_turns = array['${admin}', '${agent}']::uuid[]`);
    expect([await next("919800000025"), await next("919800000026"), await next("919800000027")]).toEqual([
      admin,
      agent,
      admin
    ]);
    await settings("lead_assign = 'nobody', lead_turns = '{}'");
  });

  it("sets no follow-up date when the setting is empty", async () => {
    await settings("lead_follow_up_days = null");
    const { contact } = await person("919800000031");
    expect((await lead((await capture({ source: "keyword", contact_id: contact }))?.id)).follow_up_on).toBeNull();
    await settings("lead_follow_up_days = 1");
  });
});

describe("who may do what", () => {
  let id = "";
  beforeAll(async () => {
    const { contact } = await person("919800000041", "Customer 41");
    id = (await capture({ source: "keyword", contact_id: contact }))?.id ?? "";
  });

  it("agents work on leads and add notes, but can't add, delete or change settings", async () => {
    await as(db, "authenticated", agent, async () => {
      expect((await attempt(db, "select id from public.leads where id = $1", [id])).rows).toHaveLength(1);
      const moved = await attempt(
        db,
        "update public.leads set stage = 'contacted', assignee = $2, follow_up_on = '2030-01-05', need = 'Two people' where id = $1",
        [id, agent]
      );
      expect(moved.error).toBe("");
      expect(moved.affected).toBe(1);
      expect((await attempt(db, "update public.leads set source = 'ad' where id = $1", [id])).ok).toBe(false);
      expect((await attempt(db, "update public.leads set enquiries = 9 where id = $1", [id])).ok).toBe(false);
      expect((await attempt(db, "insert into public.leads (source) values ('manual')")).ok).toBe(false);
      expect((await attempt(db, "delete from public.leads where id = $1", [id])).affected).toBe(0);
      const note = "insert into public.lead_events (lead_id, kind, body, actor) values ($1, $2, 'Called back', $3)";
      expect((await attempt(db, note, [id, "note", agent])).error).toBe("");
      expect((await attempt(db, note, [id, "note", owner])).ok).toBe(false);
      expect((await attempt(db, note, [id, "stage", agent])).ok).toBe(false);
      expect((await attempt(db, "delete from public.lead_events where lead_id = $1", [id])).ok).toBe(false);
      expect(
        (await attempt(db, "insert into public.lead_links (name, code, message) values ('X', 'ABCD2', 'Hi')")).ok
      ).toBe(false);
      expect((await attempt(db, "update public.settings set lead_assign = 'turns'")).affected).toBe(0);
      expect((await attempt(db, "select public.capture_lead('{}'::jsonb)")).ok).toBe(false);
    });
    const events = await attempt(
      db,
      "select kind, stage, body, actor from public.lead_events where lead_id = $1 order by id",
      [id]
    );
    expect(events.rows).toEqual([
      { kind: "created", stage: null, body: "", actor: null },
      { kind: "stage", stage: "contacted", body: "", actor: agent },
      { kind: "assigned", stage: null, body: "Agent", actor: agent },
      { kind: "follow_up", stage: null, body: "2030-01-05", actor: agent },
      { kind: "note", stage: null, body: "Called back", actor: agent }
    ]);
  });

  it("needs a reason to lose a lead, and drops it when the lead opens again", async () => {
    await as(db, "authenticated", agent, async () => {
      expect((await attempt(db, "update public.leads set stage = 'lost' where id = $1", [id])).error).toContain(
        "leads_lost_needs_a_reason"
      );
      expect(
        (await attempt(db, "update public.leads set stage = 'lost', lost_reason = 'Too far' where id = $1", [id])).error
      ).toBe("");
      expect((await attempt(db, "update public.leads set stage = 'contacted' where id = $1", [id])).error).toBe("");
    });
    expect(await lead(id)).toMatchObject({ stage: "contacted", lost_reason: "", closed_at: null });
  });

  it("only owners and admins delete leads, with their history", async () => {
    const contact = (await lead(id)).contact_id;
    const removed = await as(db, "authenticated", admin, () =>
      attempt(db, "delete from public.leads where id = $1", [id])
    );
    expect(removed.affected).toBe(1);
    expect((await attempt(db, "select 1 from public.lead_events where lead_id = $1", [id])).rows).toHaveLength(0);
    expect(await isLead(String(contact))).toBe(false);
  });

  it("shows nothing to strangers and signed-out visitors", async () => {
    await as(db, "authenticated", stranger, async () => {
      for (const table of ["leads", "lead_events", "lead_links"]) {
        expect((await attempt(db, `select * from public.${table}`)).rows, table).toHaveLength(0);
      }
      expect((await attempt(db, "update public.leads set need = 'x'")).affected).toBe(0);
    });
    await as(db, "anon", null, async () => {
      for (const table of ["leads", "lead_events", "lead_links"]) {
        expect((await attempt(db, `select * from public.${table}`)).ok, table).toBe(false);
      }
      expect((await attempt(db, "select public.capture_lead('{}'::jsonb)")).ok).toBe(false);
    });
  });

  it("keeps a lead when the person it was assigned to leaves the team", async () => {
    const { contact } = await person("919800000051");
    const saved = await capture({ source: "keyword", contact_id: contact, assignee: agent });
    const left = await attempt(db, "delete from auth.users where id = $1", [agent]);
    expect(left.error).toBe("");
    expect((await lead(saved?.id)).assignee).toBeNull();
  });
});

describe("the change itself", () => {
  it("turns chats already marked as leads into leads", async () => {
    const older = await migratedDatabase({ before: "20261227000001" });
    try {
      await older.exec(`
        insert into public.contacts (id, channel, external_id, name, is_lead, created_at) values
          ('30000000-0000-4000-8000-000000000001', 'whatsapp', '919800000061', 'Customer 61', true, '2026-11-01'),
          ('30000000-0000-4000-8000-000000000002', 'instagram', '178400062', '', false, '2026-11-01');
        insert into public.conversations (channel, contact_id) values
          ('whatsapp', '30000000-0000-4000-8000-000000000001');
      `);
      await migratedDatabase({ from: "20261227000001", into: older });
      const { rows } = await attempt(older, "select name, phone, source, stage, follow_up_on from public.leads");
      expect(rows).toEqual([
        { name: "Customer 61", phone: "919800000061", source: "chat", stage: "new", follow_up_on: null }
      ]);
      const marks = await attempt(older, "select is_lead from public.contacts order by id");
      expect(marks.rows).toEqual([{ is_lead: true }, { is_lead: false }]);
    } finally {
      await older.close();
    }
  }, 60_000);
});
