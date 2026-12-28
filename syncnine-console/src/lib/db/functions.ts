import { offerPrice, type SubscriptionStatus } from "@/lib/billing";
import { type Actor, type Context, DbError, type DbFunction, type Engine, type Row } from "@/lib/db/engine";
import { addDays, dateIn, left } from "@/lib/db/shared";

/**
 * The Console's billing rules. Each function is one change: all of it happens or none, and it notes itself in the
 * client's activity. "P0001" errors carry a sentence the actions look for.
 */
export type EventKind =
  | "client_added"
  | "details_changed"
  | "dates_changed"
  | "offer_given"
  | "offer_ended"
  | "paused"
  | "resumed"
  | "cancelled"
  | "reopened"
  | "workspace_made"
  | "sign_in_link_made"
  | "link_made"
  | "link_cancelled"
  | "client_says_paid"
  | "marked_paid";

const waiting = "status in ('open', 'client_says_paid')";
const refuse = (sentence: string) => new DbError("P0001", sentence);
const personOf = (actor: Actor) => (actor.kind === "staff" ? actor.userId : null);

/** Dates are business dates in India. */
const today = (at: Date) => dateIn("Asia/Kolkata", at);
const later = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

function note(
  { engine, actor, now }: Context,
  kind: EventKind,
  { client, invoice = null, detail = "" }: { client: string; invoice?: string | null; detail?: string }
) {
  engine.insert("events", {
    client_id: client,
    invoice_id: invoice,
    actor: personOf(actor),
    kind,
    detail: left(detail, 300),
    created_at: now
  });
}

const settingsOf = (engine: Engine) => engine.find("settings")[0] as Row;

function clientById(engine: Engine, id: unknown) {
  const client = engine.find("clients", "id = ?", [String(id)])[0];
  if (!client) throw refuse("client not found");
  return client;
}

// What a subscription's state is ------------------------------------------------------------------------------------------

type Dates = Pick<Row, "free_until" | "paid_until" | "paused" | "cancelled_at">;

/**
 * A subscription's state on a day. Cancelled and paused are set by hand. Otherwise, from the later of the free and
 * paid dates: no date yet is unpaid; within the reminder days of the end is due; after the end is overdue for the grace
 * days, then expired. The licence check, the lists and the dashboard all use this one function.
 */
export function subscriptionStatus(
  client: Dates,
  settings: { grace_days: number; reminder_days: number },
  day: string
): SubscriptionStatus {
  const { free_until: free, paid_until: paid } = client;
  const covered = later(free, paid);
  if (client.cancelled_at) return "cancelled";
  if (client.paused) return "paused";
  if (!covered) return "unpaid";
  if (day > addDays(covered, settings.grace_days)) return "expired";
  if (day > covered) return "overdue";
  if (day > addDays(covered, -settings.reminder_days)) return "due";
  return !paid || (free && paid < free) ? "trial" : "active";
}

/** Clients with their status and last payment: one by its id, or those with some statuses or words in their name. */
export const clientOverview: DbFunction = {
  access: "staff",
  run: ({ id, statuses, search, limit = 2000 }, { engine, now }) => {
    const settings = settingsOf(engine);
    const rows = id
      ? engine.find("clients", "id = ?", [String(id)])
      : engine.find(
          "clients",
          "instr(lower(name), lower(?)) > 0",
          [String(search ?? "")],
          "order by name collate nocase, id"
        );
    const paid = new Map(
      engine.sql
        .all("select client_id, max(paid_at) as at from invoices where status = 'paid' group by client_id")
        .map((row) => [row.client_id, row.at])
    );
    const day = today(now);
    const wanted = Array.isArray(statuses) && statuses.length > 0 ? new Set<string>(statuses) : null;
    return rows
      .map(({ licence_hash: _, ...client }) => ({
        ...client,
        covered_until: later(client.free_until, client.paid_until),
        status: subscriptionStatus(client as unknown as Dates, settings as never, day),
        last_paid_at: paid.get(client.id) ?? null
      }))
      .filter((client) => !wanted || wanted.has(client.status))
      .slice(0, Number(limit));
  }
};

// Clients -----------------------------------------------------------------------------------------------------------------

const details = ["name", "contact_name", "phone", "email", "cycle", "offer", "free_until", "paid_until", "notes"];
const pick = (values: Row) =>
  Object.fromEntries(details.filter((key) => key in values).map((key) => [key, values[key]]));

/** Refuses once every place in the offer is taken. One change runs at a time, so two can't take the last place. */
function takePlace(engine: Engine) {
  const used = Number(engine.sql.all("select count(*) as n from clients where offer = 1")[0]?.n);
  if (used >= settingsOf(engine).offer_places) throw refuse("no places left");
}

export const addClient: DbFunction = {
  access: "staff",
  run: ({ values }, context) => {
    const { engine, now } = context;
    if (values.offer) takePlace(engine);
    const { id } = engine.insert("clients", { ...pick(values), created_at: now }) as Row;
    note(context, "client_added", { client: id, detail: values.offer ? "On the offer" : "" });
    return id;
  }
};

/** Giving or ending the offer shows in the activity, also when cancelling ends it. */
function noteOffer(context: Context, before: Row, offer: boolean) {
  if (before.offer === offer) return;
  const detail = offer ? `${settingsOf(context.engine).offer_percent}% off` : "";
  note(context, offer ? "offer_given" : "offer_ended", { client: before.id, detail });
}

export const saveClient: DbFunction = {
  access: "staff",
  run: ({ id, values }, context) => {
    const { engine } = context;
    const before = clientById(engine, id);
    // Only someone with a subscription holds a place.
    const offer = Boolean(values.offer) && !before.cancelled_at;
    if (offer && !before.offer) takePlace(engine);
    const after = engine.update("clients", { ...pick(values), offer }, "id = ?", [before.id])[0] as Row;
    noteOffer(context, before, offer);
    const dates = before.free_until !== after.free_until || before.paid_until !== after.paid_until;
    note(context, dates ? "dates_changed" : "details_changed", {
      client: before.id,
      detail: dates ? `Free until ${after.free_until ?? "none"}, paid until ${after.paid_until ?? "none"}` : ""
    });
    return null;
  }
};

/** Pause or resume by hand. */
export const pauseClient: DbFunction = {
  access: "staff",
  run: ({ id, pause }, context) => {
    const { engine } = context;
    const client = clientById(engine, id);
    if (client.paused === Boolean(pause)) return null;
    engine.update("clients", { paused: Boolean(pause) }, "id = ?", [client.id]);
    note(context, pause ? "paused" : "resumed", { client: client.id });
    return null;
  }
};

/**
 * Cancelling ends the subscription, gives up a place in the offer and cancels a payment link still waiting. Reopening
 * brings back the subscription only.
 */
export const cancelClient: DbFunction = {
  access: "staff",
  run: ({ id, cancel }, context) => {
    const { engine, now } = context;
    const client = clientById(engine, id);
    if (Boolean(client.cancelled_at) === Boolean(cancel)) return null;
    engine.update("clients", { cancelled_at: cancel ? now : null, offer: false }, "id = ?", [client.id]);
    note(context, cancel ? "cancelled" : "reopened", { client: client.id });
    if (!cancel) return null;
    noteOffer(context, client, false);
    for (const link of engine.update("invoices", { status: "cancelled" }, `client_id = ? and ${waiting}`, [client.id]))
      note(context, "link_cancelled", { client: client.id, invoice: link.id });
    return null;
  }
};

/** Keeps which SyncNine is the client's, and the hash of the licence it checks in with. */
export const connectWorkspace: DbFunction = {
  access: "staff",
  run: ({ id, workspace, licence_hash: hash }, context) => {
    const { engine } = context;
    const client = clientById(engine, id);
    engine.update("clients", { workspace, licence_hash: hash }, "id = ?", [client.id]);
    if (client.workspace !== workspace) note(context, "workspace_made", { client: client.id });
    return null;
  }
};

/** Notes that someone made a client a new link for choosing their password. */
export const noteLink: DbFunction = {
  access: "staff",
  run: ({ id }, context) => {
    note(context, "sign_in_link_made", { client: clientById(context.engine, id).id });
    return null;
  }
};

// Payments ----------------------------------------------------------------------------------------------------------------

/** The same day `months` later, or that month's last day when it is shorter: 31 January, then 28 February. */
export function addMonths(date: string, months: number) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/**
 * What the client's next payment pays for: from the day after their paid (or free) time ends, or from today when that
 * ended longer ago than the grace days (a lapsed client doesn't pay for time they had no service).
 */
function nextPeriod(client: Row, cycle: string, settings: Row, day: string) {
  const covered = later(client.free_until, client.paid_until);
  const start = covered && covered >= addDays(day, -settings.grace_days) ? addDays(covered, 1) : day;
  return { period_start: start, period_end: addDays(addMonths(start, cycle === "yearly" ? 12 : 1), -1) };
}

function newAccessKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A payment link for the client's next period at today's price, less the offer when they have it. */
export const createInvoice: DbFunction = {
  access: "staff",
  run: ({ client: id }, context) => {
    const { engine, now } = context;
    const client = clientById(engine, id);
    const settings = settingsOf(engine);
    if (client.cancelled_at) throw refuse("client cancelled");
    if (engine.find("invoices", `client_id = ? and ${waiting}`, [client.id]).length > 0)
      throw refuse("a link is waiting");
    if (!settings.upi_id) throw refuse("no UPI ID");
    const price = client.cycle === "yearly" ? settings.yearly_price_paise : settings.monthly_price_paise;
    if (price === null) throw refuse("no price for this cycle");
    const percent = client.offer ? settings.offer_percent : 0;
    const number = Number(engine.sql.all("select coalesce(max(number), 0) + 1 as next from invoices")[0]?.next);
    const invoice = engine.insert("invoices", {
      client_id: client.id,
      number,
      cycle: client.cycle,
      ...nextPeriod(client, client.cycle, settings, today(now)),
      amount_paise: offerPrice(price, percent),
      list_price_paise: price,
      discount_percent: percent,
      access_key: newAccessKey(),
      created_at: now
    }) as Row;
    note(context, "link_made", { client: client.id, invoice: invoice.id });
    return invoice.id;
  }
};

/** Whether the link was still waiting. */
export const cancelInvoice: DbFunction = {
  access: "staff",
  run: ({ invoice: id }, context) => {
    const link = context.engine.update("invoices", { status: "cancelled" }, `id = ? and ${waiting}`, [String(id)])[0];
    if (link) note(context, "link_cancelled", { client: link.client_id, invoice: link.id });
    return Boolean(link);
  }
};

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const inWords = (date: string) => `${date.slice(8)} ${monthNames[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/**
 * Marks a payment received: the client is paid up to the end of the period, worked out again on the day it's marked.
 * A second time changes nothing. Answers the last paid day.
 */
export const markInvoicePaid: DbFunction = {
  access: "staff",
  run: ({ invoice: id }, context) => {
    const { engine, actor, now } = context;
    const invoice = engine.find("invoices", "id = ?", [String(id)])[0];
    if (!invoice) throw refuse("invoice not found");
    if (invoice.status === "paid") return invoice.period_end;
    if (invoice.status === "cancelled") throw refuse("invoice cancelled");
    const client = clientById(engine, invoice.client_id);
    const period = nextPeriod(client, invoice.cycle, settingsOf(engine), today(now));
    engine.update("invoices", { ...period, status: "paid", paid_at: now, marked_by: personOf(actor) }, "id = ?", [
      invoice.id
    ]);
    engine.update("clients", { paid_until: period.period_end }, "id = ?", [client.id]);
    note(context, "marked_paid", {
      client: client.id,
      invoice: invoice.id,
      detail: `Paid until ${inWords(period.period_end)}`
    });
    return period.period_end;
  }
};

// For clients, through the server -----------------------------------------------------------------------------------------

const invoiceWithKey = (engine: Engine, id: unknown, key: unknown) =>
  engine.find("invoices", "id = ? and access_key = ?", [String(id), String(key)])[0];

/** What a pay page shows, only with the invoice's own key. */
export const invoiceForPayment: DbFunction = {
  access: "server",
  run: ({ invoice: id, key }, { engine }) => {
    const invoice = invoiceWithKey(engine, id, key);
    if (!invoice) return null;
    const settings = settingsOf(engine);
    const { client_id: client, access_key: _, marked_by: __, created_at: ___, ...shown } = invoice;
    return {
      ...shown,
      client_name: clientById(engine, client).name,
      plan_name: settings.plan_name,
      seller_name: settings.seller_name,
      upi_id: settings.upi_id,
      payee_name: settings.payee_name || settings.seller_name,
      gstin: settings.gstin
    };
  }
};

/** "I've paid" from the pay page. Answers the invoice's status after, or null for a wrong key. */
export const claimInvoicePaid: DbFunction = {
  access: "server",
  run: ({ invoice: id, key, utr }, context) => {
    if (!/^[0-9]{12}$/.test(String(utr))) throw refuse("invalid reference");
    const invoice = invoiceWithKey(context.engine, id, key);
    if (!invoice) return null;
    if (invoice.status !== "open") return invoice.status;
    context.engine.update("invoices", { status: "client_says_paid", utr, claimed_at: context.now }, "id = ?", [
      invoice.id
    ]);
    note(context, "client_says_paid", {
      client: invoice.client_id,
      invoice: invoice.id,
      detail: `UPI reference ${utr}`
    });
    return "client_says_paid";
  }
};

/**
 * A client's SyncNine checks in every hour, by the SHA-256 of its licence. Answers the subscription's status, how long
 * it is covered and the payment link waiting, or null for an unknown licence.
 */
export const licenceStatus: DbFunction = {
  access: "server",
  run: ({ hash }, { engine, now }) => {
    const client = engine.find("clients", "licence_hash = ?", [String(hash)])[0];
    if (!client) return null;
    engine.update("clients", { licence_checked_at: now }, "id = ?", [client.id]);
    const settings = settingsOf(engine);
    const covered = later(client.free_until, client.paid_until);
    const link = engine.find(
      "invoices",
      `client_id = ? and ${waiting}`,
      [client.id],
      "order by created_at desc limit 1"
    )[0];
    return {
      status: subscriptionStatus(client as unknown as Dates, settings as never, today(now)),
      covered_until: covered,
      pauses_after: covered ? addDays(covered, settings.grace_days) : null,
      invoice_id: link?.id ?? null,
      invoice_key: link?.access_key ?? null,
      invoice_status: link?.status ?? null
    };
  }
};
