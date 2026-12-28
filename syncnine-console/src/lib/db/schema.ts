import { accountColumns, accountFunctions, accountRelations, accountTables } from "@/lib/db/accounts";
import type { Schema } from "@/lib/db/engine";
import {
  addClient,
  cancelClient,
  cancelInvoice,
  claimInvoicePaid,
  clientOverview,
  connectWorkspace,
  createInvoice,
  invoiceForPayment,
  licenceStatus,
  markInvoicePaid,
  noteLink,
  pauseClient,
  saveClient
} from "@/lib/db/functions";
import { hitColumns, hitTables, visitorRelease, visitorTake } from "@/lib/db/limits";
import { now } from "@/lib/db/shared";

/**
 * The Console's one database: the Studio's clients, their subscriptions and UPI payments. Only the Studio's own team
 * signs in. Clients reach two things without signing in, both through functions only the server calls: their pay page
 * (with the invoice's own key) and their SyncNine's licence check.
 */
const tables = `
create table staff (
  user_id text primary key references accounts (user_id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  role text not null default 'admin' check (role in ('owner', 'admin')),
  created_at text not null default ${now}
) strict;

-- The plan, prices and where payments go.
create table settings (
  id integer primary key default 1 check (id = 1),
  seller_name text not null default 'AgentNine Studio' check (length(seller_name) between 1 and 80),
  plan_name text not null default 'Basic' check (length(plan_name) between 1 and 40),
  -- No payment link can be made for a billing without its price.
  monthly_price_paise integer default 349900 check (monthly_price_paise between 100 and 100000000),
  yearly_price_paise integer check (yearly_price_paise between 100 and 1000000000),
  -- Empty until the owner fills it in. No payment link can be made before that.
  upi_id text not null default '',
  -- The name UPI apps show beside the UPI ID. Empty means the seller name.
  payee_name text not null default '' check (length(payee_name) <= 80),
  -- Days after the paid period ends before a client's SyncNine pauses.
  grace_days integer not null default 7 check (grace_days between 0 and 60),
  -- Days before the paid period ends when a client shows as due and their SyncNine shows a reminder.
  reminder_days integer not null default 7 check (reminder_days between 1 and 30),
  -- The launch offer: a percent off the monthly price for a set number of clients.
  offer_percent integer not null default 20 check (offer_percent between 1 and 90),
  -- 0 stops giving the offer. Clients who already have it keep it.
  offer_places integer not null default 20 check (offer_places between 0 and 1000),
  -- With a GSTIN, receipts show it.
  gstin text not null default '',
  updated_at text not null default ${now}
) strict;
insert into settings default values;

create table clients (
  id text primary key,
  name text not null check (length(name) between 1 and 120),
  contact_name text not null default '' check (length(contact_name) <= 120),
  -- WhatsApp number with country code, digits only.
  phone text not null default '',
  email text not null default '' check (length(email) <= 254),
  cycle text not null default 'monthly' check (cycle in ('monthly', 'yearly')),
  free_until text,
  paid_until text,
  -- Paused by hand, whatever the dates say.
  paused integer not null default 0 check (paused in (0, 1)),
  cancelled_at text,
  -- On the launch offer, until the subscription is cancelled.
  offer integer not null default 0 check (offer in (0, 1)),
  -- The client's own SyncNine, once it's made: its id there, and the SHA-256 of the licence it checks in with.
  workspace text unique,
  licence_hash text unique,
  licence_checked_at text,
  notes text not null default '' check (length(notes) <= 2000),
  created_at text not null default ${now},
  constraint offer_is_monthly check (offer = 0 or (cycle = 'monthly' and cancelled_at is null))
) strict;
create index clients_name_idx on clients (name collate nocase);
create index clients_offer_idx on clients (id) where offer = 1;

create table invoices (
  id text primary key,
  client_id text not null references clients (id) on delete cascade,
  number integer not null unique check (number > 0),
  cycle text not null check (cycle in ('monthly', 'yearly')),
  period_start text not null,
  period_end text not null check (period_end >= period_start),
  amount_paise integer not null check (amount_paise between 100 and 1000000000),
  -- What the price was when the link was made, so the pay page and receipt can show the discount.
  list_price_paise integer not null check (list_price_paise between 100 and 1000000000),
  discount_percent integer not null default 0 check (discount_percent between 0 and 90),
  status text not null default 'open' check (status in ('open', 'client_says_paid', 'paid', 'cancelled')),
  -- The 12-digit UPI reference the client types after paying, to match in the UPI app.
  utr text not null default '',
  claimed_at text,
  paid_at text,
  marked_by text references staff (user_id) on delete set null,
  -- In the pay link: 32 random bytes in hex.
  access_key text not null,
  created_at text not null default ${now},
  check (amount_paise <= list_price_paise)
) strict;
create index invoices_client_idx on invoices (client_id, created_at desc);
create index invoices_status_idx on invoices (status, created_at desc);

-- What happened, for the client's page. Each change writes its own line (functions.ts).
create table events (
  id integer primary key autoincrement,
  client_id text references clients (id) on delete cascade,
  invoice_id text references invoices (id) on delete set null,
  actor text references staff (user_id) on delete set null,
  kind text not null check (length(kind) between 1 and 40),
  detail text not null default '' check (length(detail) <= 300),
  created_at text not null default ${now}
) strict;
create index events_client_idx on events (client_id, created_at desc);
`;

const hex = /^[0-9a-f]{64}$/;

export const schema: Schema = {
  migrations: [accountTables + hitTables + tables],
  tables: {
    ...accountColumns,
    ...hitColumns,
    staff: { key: "user_id", columns: { user_id: "id", name: "text", role: "text", created_at: "time" } },
    settings: {
      key: "id",
      touch: true,
      patterns: {
        upi_id: /^([A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63})?$/,
        gstin: /^([0-9]{2}[A-Z0-9]{13})?$/
      },
      columns: {
        id: "boolean",
        seller_name: "text",
        plan_name: "text",
        monthly_price_paise: "number?",
        yearly_price_paise: "number?",
        upi_id: "text",
        payee_name: "text",
        grace_days: "number",
        reminder_days: "number",
        offer_percent: "number",
        offer_places: "number",
        gstin: "text",
        updated_at: "time"
      }
    },
    clients: {
      key: "id",
      newIds: ["id"],
      patterns: { phone: /^([0-9]{8,15})?$/, workspace: /^[a-z0-9]{10}$/, licence_hash: hex },
      columns: {
        id: "id",
        name: "text",
        contact_name: "text",
        phone: "text",
        email: "text",
        cycle: "text",
        free_until: "date?",
        paid_until: "date?",
        paused: "boolean",
        cancelled_at: "time?",
        offer: "boolean",
        workspace: "text?",
        licence_hash: "text?",
        licence_checked_at: "time?",
        notes: "text",
        created_at: "time"
      }
    },
    invoices: {
      key: "id",
      newIds: ["id"],
      patterns: { utr: /^([0-9]{12})?$/, access_key: hex },
      columns: {
        id: "id",
        client_id: "id",
        number: "number",
        cycle: "text",
        period_start: "date",
        period_end: "date",
        amount_paise: "number",
        list_price_paise: "number",
        discount_percent: "number",
        status: "text",
        utr: "text",
        claimed_at: "time?",
        paid_at: "time?",
        marked_by: "id?",
        access_key: "text",
        created_at: "time"
      }
    },
    events: {
      key: "id",
      columns: {
        id: "number",
        client_id: "id?",
        invoice_id: "id?",
        actor: "id?",
        kind: "text",
        detail: "text",
        created_at: "time"
      }
    }
  },
  relations: [
    ...accountRelations,
    { from: "staff", column: "user_id", to: "accounts" },
    { from: "invoices", column: "client_id", to: "clients" },
    { from: "invoices", column: "marked_by", to: "staff" },
    { from: "events", column: "client_id", to: "clients" },
    { from: "events", column: "invoice_id", to: "invoices" },
    { from: "events", column: "actor", to: "staff" }
  ],
  // The team reads. Everything they change goes through a function below, which also notes it in the activity. Not
  // listed, so for the server only: accounts, sessions, links, visitor_hits.
  access: {
    staff: { read: "staff" },
    settings: { read: "staff", update: { level: "owner" } },
    clients: { read: "staff" },
    invoices: { read: "staff" },
    events: { read: "staff" }
  },
  hooks: {},
  functions: {
    ...accountFunctions,
    visitor_take: visitorTake(["sign_in", "pay"]),
    visitor_release: visitorRelease,
    client_overview: clientOverview,
    add_client: addClient,
    save_client: saveClient,
    pause_client: pauseClient,
    cancel_client: cancelClient,
    connect_workspace: connectWorkspace,
    note_link: noteLink,
    create_invoice: createInvoice,
    cancel_invoice: cancelInvoice,
    mark_invoice_paid: markInvoicePaid,
    invoice_for_payment: invoiceForPayment,
    claim_invoice_paid: claimInvoicePaid,
    licence_status: licenceStatus
  },
  live: []
};
