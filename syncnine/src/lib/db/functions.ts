import { type Context, DbError, type DbFunction, type Hooks, type Row } from "@/lib/db/engine";
import { addDays, dateIn, left } from "@/lib/db/shared";

const open = "stage in ('new', 'contacted', 'booked')";
const closed = (stage: string) => stage === "won" || stage === "lost";
const isEmpty = (value: unknown) => !value || (typeof value === "object" && Object.keys(value).length === 0);

/** One contact and one chat per person and channel, even when Meta sends two events at once. */
export const ensureConversation: DbFunction = {
  access: "server",
  run: ({ p_channel: channel, p_external_id: externalId, p_name, p_username }, { engine }) => {
    const name = left(p_name, 120);
    const username = left(p_username, 120);
    let contact = engine.find("contacts", "channel = ? and external_id = ?", [channel, externalId])[0];
    const created = !contact;
    if (!contact) {
      contact = engine.insert("contacts", { channel, external_id: externalId, name, username }) as Row;
    } else if ((name && name !== contact.name) || (username && username !== contact.username)) {
      // A name Meta leaves out never wipes the saved one.
      engine.update("contacts", { name: name || contact.name, username: username || contact.username }, "id = ?", [
        contact.id
      ]);
    }
    const chat =
      engine.find("conversations", "channel = ? and contact_id = ?", [channel, contact.id])[0] ??
      (engine.insert("conversations", { channel, contact_id: contact.id }) as Row);
    return [{ contact_id: contact.id, conversation_id: chat.id, created }];
  }
};

/** Moves a chat to the top after a message. A customer's message reopens it and counts as unread. */
export const bumpConversation: DbFunction = {
  access: "server",
  run: ({ p_conversation: id, p_from_customer: fromCustomer, p_at, p_preview }, { engine }) => {
    const chat = engine.find("conversations", "id = ?", [id])[0];
    if (!chat) return null;
    const at = new Date(p_at).toISOString();
    const newest = at >= chat.last_message_at;
    const patch: Row = {};
    if (newest) {
      patch.last_message_at = at;
      patch.last_preview = left(p_preview, 200);
    }
    if (fromCustomer) {
      patch.last_customer_at = chat.last_customer_at && chat.last_customer_at > at ? chat.last_customer_at : at;
      patch.unread = chat.unread + 1;
      patch.status = "open";
    }
    engine.update("conversations", patch, "id = ?", [id]);
    return null;
  }
};

/** Campaign counts by status, for the campaigns list. */
export const campaignStats: DbFunction = {
  access: "staff",
  run: ({ p_ids: ids }, { engine }) =>
    engine.sql.all(
      "select campaign_id, status, count(*) as total from campaign_recipients where campaign_id in (select value from json_each(?)) group by campaign_id, status",
      [JSON.stringify(ids ?? [])]
    )
};

/** The "Lead" mark on a person's chat: on while they have an open lead. */
function markLead({ engine }: Context, contactId: string | null | undefined) {
  if (!contactId) return;
  const is = engine.find("leads", `contact_id = ? and ${open}`, [contactId], "limit 1").length > 0;
  engine.update("contacts", { is_lead: is }, "id = ? and is_lead <> ?", [contactId, is ? 1 : 0]);
}

/** Keeps a lead's dates, history and mark right, whoever changes it. */
export const leadHooks: Hooks = {
  beforeUpdate(patch, old, { now }) {
    const next: Row = { ...old, ...patch };
    const out: Row = { ...patch, updated_at: now.toISOString() };
    if (next.stage !== "lost") out.lost_reason = "";
    if (next.stage !== old.stage) out.closed_at = closed(next.stage) ? now.toISOString() : null;
    // Nobody follows up a closed lead.
    if (closed(next.stage)) out.follow_up_on = null;
    if (closed(next.stage) || !next.follow_up_on) out.follow_up_note = "";
    return out;
  },
  after({ old, now }, context) {
    const { engine, actor } = context;
    if (old && now) {
      const who = actor.kind === "staff" ? actor.userId : null;
      const note = (values: Row) => engine.insert("lead_events", { lead_id: now.id, actor: who, ...values });
      if (now.stage !== old.stage) note({ kind: "stage", stage: now.stage, body: now.lost_reason });
      if (now.assignee !== old.assignee) {
        const person = now.assignee ? engine.find("staff", "user_id = ?", [now.assignee])[0] : undefined;
        note({ kind: "assigned", body: person?.name ?? "" });
      }
      if (who && now.follow_up_on && now.follow_up_on !== old.follow_up_on)
        note({ kind: "follow_up", body: now.follow_up_on });
    }
    markLead(context, now?.contact_id);
    if (old?.contact_id !== now?.contact_id) markLead(context, old?.contact_id);
  }
};

/** Someone leaving the team hands their leads back, with a line in each lead's history. */
export const staffHooks: Hooks = {
  beforeDelete(old, { engine, actor }) {
    engine.update("leads", { assignee: null }, "assignee = ?", [old.user_id], actor);
  }
};

function whoseTurn({ engine }: Context, settings: Row): string | null {
  const turns: string[] = settings.lead_turns ?? [];
  const people = engine
    .find("staff", "1", [], "order by created_at, user_id")
    .map((person) => person.user_id as string)
    .filter((id) => turns.length === 0 || turns.includes(id));
  if (people.length === 0) return null;
  const next = people[(people.indexOf(settings.lead_last_assignee) + 1) % people.length] ?? null;
  engine.update("settings", { lead_last_assignee: next }, "id = 1");
  return next;
}

/**
 * Adds a lead, or updates the person's open one. p_lead:
 *   source       form, keyword, link, ad, chat or manual
 *   contact_id   the person, or channel + external_id (+ name, username) for someone who only commented
 *   phone        by hand: a number, matched to their WhatsApp chat when there is one
 *   link_code    the code found in a message; an unknown or switched-off code adds nothing
 *   detail, need, answers, ad, name, actor, assignee (may be empty: nobody), follow_up_on
 * Answers {"id", "created", "assignee"}, or null when nothing was added.
 */
export const captureLead: DbFunction = {
  access: "server",
  run: ({ p_lead: lead }, context) => {
    const { engine, now } = context;
    if (!lead || typeof lead !== "object") throw new DbError("22P02", "capture_lead needs a lead.");
    const text = (name: string, most: number) => left(String(lead[name] ?? "").trim(), most);
    const source = lead.source;
    const actor: string | null = lead.actor || null;
    const username = text("username", 120);
    const need = text("need", 500);
    let detail = text("detail", 200);
    let name = text("name", 120);
    let phone = String(lead.phone ?? "");
    let channel: string | null = lead.channel || null;
    let contactId: string | null = lead.contact_id || null;
    let linkId: string | null = null;

    if ("link_code" in lead) {
      const link = engine.find("lead_links", "code = ? and active", [String(lead.link_code ?? "").toUpperCase()])[0];
      if (!link) return null;
      linkId = link.id;
      detail = link.name;
    }

    const externalId = left(lead.external_id, 64);
    if (!contactId && channel && externalId) {
      const known = engine.find("contacts", "channel = ? and external_id = ?", [channel, externalId])[0];
      if (known) {
        const patch = { name: known.name || name, username: username || known.username };
        if (patch.name !== known.name || patch.username !== known.username)
          engine.update("contacts", patch, "id = ?", [known.id]);
        contactId = known.id;
      } else {
        contactId = engine.insert("contacts", { channel, external_id: externalId, name, username })?.id ?? null;
      }
    } else if (!contactId && phone) {
      contactId = engine.find("contacts", "channel = 'whatsapp' and external_id = ?", [phone])[0]?.id ?? null;
    }

    let knownAs = username;
    if (contactId) {
      const person = engine.find("contacts", "id = ?", [contactId])[0];
      if (!person) return null;
      channel = person.channel;
      name = name || person.name;
      knownAs = username || person.username;
      if (!phone && person.channel === "whatsapp" && /^[0-9]{8,15}$/.test(person.external_id))
        phone = person.external_id;
    }

    const settings = engine.find("settings")[0] as Row;
    let followUp: string | null = lead.follow_up_on || null;
    if (!followUp && settings.lead_follow_up_days !== null)
      followUp = addDays(dateIn(settings.time_zone, now), settings.lead_follow_up_days);

    const current = engine.find(
      "leads",
      `${open} and (contact_id = ? or (contact_id is null and ? <> '' and phone = ?))`,
      [contactId, phone, phone],
      "order by (contact_id is not null) desc, created_at limit 1"
    )[0];
    if (current) {
      const answer = { id: current.id, created: false, assignee: current.assignee };
      // Marking a chat that already has an open lead changes nothing.
      if (source === "chat") return answer;
      // A second message within 10 minutes is the same enquiry, not a new one.
      const again =
        Date.parse(current.last_enquiry_at) < now.getTime() - 10 * 60_000 || source === "form" || source === "manual";
      const dates = [current.follow_up_on, followUp].filter(Boolean).sort();
      engine.update(
        "leads",
        {
          contact_id: current.contact_id ?? contactId,
          channel: current.channel ?? channel,
          name: current.name || name,
          username: current.username || knownAs,
          phone: current.phone || phone,
          need: need || current.need,
          answers: isEmpty(lead.answers) ? current.answers : lead.answers,
          ad: isEmpty(current.ad) ? (lead.ad ?? {}) : current.ad,
          link_id: current.link_id ?? linkId,
          enquiries: current.enquiries + (again ? 1 : 0),
          last_enquiry_at: now.toISOString(),
          // They're asking now, so a follow-up planned for later moves closer. An overdue one stays overdue.
          follow_up_on: dates[0] ?? null
        },
        "id = ?",
        [current.id]
      );
      if (again) {
        const body = left([detail, need].filter(Boolean).join(": "), 2000);
        engine.insert("lead_events", { lead_id: current.id, kind: "enquiry", body, actor });
      }
      return answer;
    }

    let assignee: string | null = null;
    if ("assignee" in lead) {
      assignee = lead.assignee ? (engine.find("staff", "user_id = ?", [lead.assignee])[0]?.user_id ?? null) : null;
    } else {
      // Whoever already handles the person's chat keeps them.
      const chat = engine.find("conversations", "contact_id = ? and assignee is not null", [contactId], "limit 1")[0];
      assignee = chat?.assignee ?? null;
      if (!assignee && settings.lead_assign === "person") assignee = settings.lead_assignee;
      if (!assignee && settings.lead_assign === "turns") assignee = whoseTurn(context, settings);
    }

    const saved = engine.insert("leads", {
      contact_id: contactId,
      channel,
      name,
      username: knownAs,
      phone,
      source,
      source_detail: detail,
      link_id: linkId,
      need,
      answers: lead.answers ?? {},
      ad: lead.ad ?? {},
      assignee,
      follow_up_on: followUp,
      created_by: actor,
      last_enquiry_at: now,
      created_at: now
    }) as Row;
    engine.insert("lead_events", { lead_id: saved.id, kind: "created", body: detail, actor });
    return { id: saved.id, created: true, assignee };
  }
};
