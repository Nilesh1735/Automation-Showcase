import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { offerPrice } from "@/lib/billing";
import { migratedDatabase } from "./support/database";

const owner = "00000000-0000-4000-8000-000000000001";
const admin = "00000000-0000-4000-8000-000000000002";
const stranger = "00000000-0000-4000-8000-000000000003";
const hash = "a".repeat(64);

let db: PGlite;
let today = "";
let started: Record<string, unknown> | undefined;

type Outcome = { ok: boolean; rows: Record<string, unknown>[]; affected: number; error: string };

async function attempt(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query<Record<string, unknown>>(sql, params);
    return { ok: true, rows: result.rows, affected: result.affectedRows ?? 0, error: "" };
  } catch (error) {
    return { ok: false, rows: [], affected: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

async function as<T>(role: "anon" | "authenticated" | "service_role", userId: string | null, run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

/** A date `days` from today, as YYYY-MM-DD. */
function shift(days: number) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const dateText = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "").slice(0, 10);

beforeAll(async () => {
  db = await migratedDatabase();
  await db.exec(`
    insert into auth.users (id) values ('${owner}'), ('${admin}'), ('${stranger}');
    insert into public.staff (user_id, name, role) values ('${owner}', 'Owner', 'owner'), ('${admin}', 'Admin', 'admin');
  `);
  // The billing tests start from a console with no prices yet. The offer's tests set theirs.
  started = (
    await db.query<Record<string, unknown>>(
      "select monthly_price_paise, yearly_price_paise, offer_percent, offer_places from public.settings"
    )
  ).rows[0];
  await db.exec("update public.settings set monthly_price_paise = null");
  today = dateText((await db.query<{ d: unknown }>("select public.business_today() as d")).rows[0]?.d);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("subscription_status", () => {
  const status = async (free: string | null, paid: string | null, paused = false, cancelled = false) =>
    (
      await db.query<{ s: string }>(
        "select public.subscription_status($1::date, $2::date, $3, $4::timestamptz, 7, 7, $5::date) as s",
        [free, paid, paused, cancelled ? new Date().toISOString() : null, today]
      )
    ).rows[0]?.s;

  it("follows the paid and free dates", async () => {
    expect(await status(null, null)).toBe("unpaid");
    expect(await status(shift(20), null)).toBe("trial");
    expect(await status(null, shift(20))).toBe("active");
    expect(await status(null, shift(7))).toBe("active");
    expect(await status(null, shift(6))).toBe("due");
    expect(await status(null, shift(0))).toBe("due");
    expect(await status(null, shift(-1))).toBe("overdue");
    expect(await status(null, shift(-7))).toBe("overdue");
    expect(await status(null, shift(-8))).toBe("expired");
    expect(await status(shift(-30), shift(20))).toBe("active");
  });
  it("puts hand-set pauses and cancellations first", async () => {
    expect(await status(null, shift(20), true)).toBe("paused");
    expect(await status(null, shift(20), true, true)).toBe("cancelled");
  });
});

describe("billing flow", () => {
  let client = "";
  let invoice = "";
  let key = "";

  it("adds a client with free days", async () => {
    await as("authenticated", admin, async () => {
      const added = await attempt(
        "insert into public.clients (name, phone, cycle, free_until, licence_hash) values ('Customer 1', '919800000001', 'monthly', $1, $2) returning id",
        [shift(10), hash]
      );
      expect(added.error).toBe("");
      client = String(added.rows[0]?.id);
      const overview = await attempt("select status, covered_until from public.client_overview where id = $1", [
        client
      ]);
      expect(overview.rows[0]?.status).toBe("trial");
    });
  });

  it("needs a price before a payment link, and only the owner sets prices", async () => {
    await as("authenticated", admin, async () => {
      expect((await attempt("select public.create_invoice($1)", [client])).error).toContain("no price");
      expect((await attempt("update public.settings set monthly_price_paise = 100000")).affected).toBe(0);
    });
    await as("authenticated", owner, async () => {
      expect(
        (await attempt("update public.settings set monthly_price_paise = 100000, yearly_price_paise = 1000000"))
          .affected
      ).toBe(1);
    });
  });

  it("makes a link for the period after the free days", async () => {
    await as("authenticated", admin, async () => {
      const made = await attempt("select public.create_invoice($1) as id", [client]);
      expect(made.error).toBe("");
      invoice = String(made.rows[0]?.id);
      const row = await attempt(
        "select number, amount_paise, period_start, period_end, status, access_key from public.invoices where id = $1",
        [invoice]
      );
      expect(row.rows[0]?.number).toBe(1);
      expect(row.rows[0]?.amount_paise).toBe(100000);
      expect(dateText(row.rows[0]?.period_start)).toBe(shift(11));
      expect(row.rows[0]?.status).toBe("open");
      key = String(row.rows[0]?.access_key);
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect((await attempt("update public.invoices set amount_paise = 1 where id = $1", [invoice])).ok).toBe(false);
    });
  });

  it("shows the pay page and takes the client's claim only with the right key", async () => {
    await as("service_role", null, async () => {
      expect(
        (await attempt("select public.invoice_for_payment($1, $2) as p", [invoice, "b".repeat(64)])).rows[0]?.p
      ).toBeNull();
      const page = (await attempt("select public.invoice_for_payment($1, $2) as p", [invoice, key])).rows[0]
        ?.p as Record<string, unknown>;
      expect(page).toMatchObject({
        client_name: "Customer 1",
        upi_id: "nileshraj1735@okaxis",
        amount_paise: 100000,
        plan_name: "Basic"
      });
      expect(page.payee_name).toBe("AgentNine Studio");
      expect(
        (await attempt("select public.claim_invoice_paid($1, $2, '123456789012') as s", [invoice, "b".repeat(64)]))
          .rows[0]?.s
      ).toBeNull();
      expect((await attempt("select public.claim_invoice_paid($1, $2, '12345') as s", [invoice, key])).ok).toBe(false);
      expect(
        (await attempt("select public.claim_invoice_paid($1, $2, '123456789012') as s", [invoice, key])).rows[0]?.s
      ).toBe("client_says_paid");
    });
  });

  it("reports the licence with the waiting payment link", async () => {
    await as("service_role", null, async () => {
      expect((await attempt("select public.licence_status($1) as l", ["c".repeat(64)])).rows[0]?.l).toBeNull();
      const licence = (await attempt("select public.licence_status($1) as l", [hash])).rows[0]?.l as Record<
        string,
        unknown
      >;
      expect(licence).toMatchObject({
        status: "trial",
        invoice_id: invoice,
        invoice_key: key,
        invoice_status: "client_says_paid"
      });
      expect(licence.covered_until).toBe(shift(10));
      expect(licence.pauses_after).toBe(shift(17));
    });
  });

  it("marks paid, extending from the end of the free days, once", async () => {
    await as("authenticated", admin, async () => {
      const marked = await attempt("select public.mark_invoice_paid($1) as d", [invoice]);
      expect(marked.error).toBe("");
      const again = await attempt("select public.mark_invoice_paid($1) as d", [invoice]);
      expect(dateText(again.rows[0]?.d)).toBe(dateText(marked.rows[0]?.d));
      const overview = await attempt("select status, paid_until from public.client_overview where id = $1", [client]);
      expect(overview.rows[0]?.status).toBe("active");
      expect(dateText(overview.rows[0]?.paid_until)).toBe(dateText(marked.rows[0]?.d));
      const events = await attempt("select kind from public.events where client_id = $1 order by id", [client]);
      expect(events.rows.map((row) => row.kind)).toEqual(["link_made", "client_says_paid", "marked_paid"]);
    });
    await as("service_role", null, async () => {
      const licence = (await attempt("select public.licence_status($1) as l", [hash])).rows[0]?.l as Record<
        string,
        unknown
      >;
      expect(licence).toMatchObject({ status: "active", invoice_id: null });
    });
  });

  it("starts a lapsed client's next period today", async () => {
    await as("authenticated", admin, async () => {
      const added = await attempt(
        "insert into public.clients (name, cycle, paid_until) values ('Lead 004', 'yearly', $1) returning id",
        [shift(-40)]
      );
      const lapsed = String(added.rows[0]?.id);
      expect((await attempt("select status from public.client_overview where id = $1", [lapsed])).rows[0]?.status).toBe(
        "expired"
      );
      const made = await attempt("select public.create_invoice($1) as id", [lapsed]);
      const row = await attempt("select amount_paise, period_start from public.invoices where id = $1", [
        made.rows[0]?.id
      ]);
      expect(row.rows[0]?.amount_paise).toBe(1000000);
      expect(dateText(row.rows[0]?.period_start)).toBe(today);
    });
  });
});

describe("launch offer", () => {
  const add = (name: string, offer = true, cycle = "monthly") =>
    attempt("insert into public.clients (name, offer, cycle) values ($1, $2, $3) returning id", [name, offer, cycle]);
  const used = async () =>
    Number((await db.query<{ n: number }>("select count(*)::int as n from public.clients where offer")).rows[0]?.n);
  const kinds = async (client: string) =>
    (await attempt("select kind, detail from public.events where client_id = $1 order by id", [client])).rows;
  let first = "";

  it("starts at 3,499 a month with 20% off for 20 clients", () => {
    expect(started).toEqual({
      monthly_price_paise: 349900,
      yearly_price_paise: null,
      offer_percent: 20,
      offer_places: 20
    });
  });

  it("charges a client on the offer 2,799 and keeps the full price on the link", async () => {
    await db.exec("update public.settings set monthly_price_paise = 349900");
    await as("authenticated", admin, async () => {
      first = String((await add("Offer 1")).rows[0]?.id);
      const link = await attempt("select public.create_invoice($1) as id", [first]);
      const row = await attempt(
        "select amount_paise, list_price_paise, discount_percent, access_key from public.invoices where id = $1",
        [link.rows[0]?.id]
      );
      expect(row.rows[0]).toMatchObject({ amount_paise: 279900, list_price_paise: 349900, discount_percent: 20 });
      const full = String((await add("Full price", false)).rows[0]?.id);
      const fullLink = await attempt("select public.create_invoice($1) as id", [full]);
      const fullRow = await attempt(
        "select amount_paise, list_price_paise, discount_percent from public.invoices where id = $1",
        [fullLink.rows[0]?.id]
      );
      expect(fullRow.rows[0]).toEqual({ amount_paise: 349900, list_price_paise: 349900, discount_percent: 0 });
      await db.exec("reset role; set role service_role");
      const page = await attempt("select public.invoice_for_payment($1, $2) as p", [
        link.rows[0]?.id,
        row.rows[0]?.access_key
      ]);
      expect(page.rows[0]?.p).toMatchObject({ amount_paise: 279900, list_price_paise: 349900, discount_percent: 20 });
    });
  });

  it("rounds like the app does", async () => {
    for (const [price, percent] of [
      [349900, 20],
      [99950, 10],
      [100, 90],
      [100000000, 33],
      [349900, 0]
    ] as const) {
      const row = await db.query<{ p: number }>("select public.offer_price($1, $2) as p", [price, percent]);
      expect(row.rows[0]?.p, `${price} at ${percent}%`).toBe(offerPrice(price, percent));
    }
  });

  it("is for monthly billing only", async () => {
    await as("authenticated", admin, async () => {
      expect((await add("Yearly", true, "yearly")).error).toContain("clients_offer_is_monthly");
      expect((await attempt("update public.clients set cycle = 'yearly' where id = $1", [first])).ok).toBe(false);
    });
  });

  it("gives 20 places and refuses the 21st client, new or old", async () => {
    await as("authenticated", admin, async () => {
      for (let number = 2; number <= 20; number += 1) {
        const added = await add(`Offer ${number}`);
        expect(added.error, `Offer ${number}`).toBe("");
      }
      expect((await add("Offer 21")).error).toContain("no places left");
      const later = String((await add("Offer 21", false)).rows[0]?.id);
      expect((await attempt("update public.clients set offer = true where id = $1", [later])).error).toContain(
        "no places left"
      );
      // Saving someone who already has a place still works.
      expect((await attempt("update public.clients set offer = true, notes = 'x' where id = $1", [first])).error).toBe(
        ""
      );
    });
    expect(await used()).toBe(20);
  });

  it("opens a place when a client cancels, and reopening doesn't take it back", async () => {
    await as("authenticated", admin, async () => {
      await attempt("update public.clients set cancelled_at = now() where id = $1", [first]);
      expect(await used()).toBe(19);
      expect((await kinds(first)).at(-1)).toEqual({ kind: "offer_ended", detail: "" });
      expect((await add("Next client")).error).toBe("");
      const back = await attempt("update public.clients set cancelled_at = null where id = $1 returning offer", [
        first
      ]);
      expect(back.rows[0]?.offer).toBe(false);
      expect((await attempt("update public.clients set offer = true where id = $1", [first])).ok).toBe(false);
    });
    expect(await used()).toBe(20);
  });

  it("lets the owner add places or stop the offer without taking it from anyone", async () => {
    await as("authenticated", admin, async () => {
      expect((await attempt("update public.settings set offer_places = 50")).affected).toBe(0);
    });
    await as("authenticated", owner, async () => {
      expect((await attempt("update public.settings set offer_places = 21")).affected).toBe(1);
      expect((await attempt("update public.clients set offer = true where id = $1", [first])).error).toBe("");
      expect((await kinds(first)).at(-1)).toEqual({ kind: "offer_given", detail: "20% off" });
      expect((await attempt("update public.settings set offer_places = 0")).affected).toBe(1);
      expect((await add("Too late")).error).toContain("no places left");
      expect((await attempt("update public.settings set offer_percent = 0")).ok).toBe(false);
    });
    expect(await used()).toBe(21);
  });

  it("shows the offer in the client list", async () => {
    await as("authenticated", admin, async () => {
      expect((await attempt("select offer from public.client_overview where id = $1", [first])).rows[0]?.offer).toBe(
        true
      );
    });
  });

  it("upgrades a console in use: prices, clients and payments stay as they were", async () => {
    const old = await migratedDatabase({ before: "20261227000001" });
    await old.exec(`
      update public.settings set monthly_price_paise = 99900;
      insert into public.clients (name) values ('Customer 1');
      select public.create_invoice((select id from public.clients));
    `);
    await migratedDatabase({ from: "20261227000001", into: old });
    const settings = await old.query("select monthly_price_paise, offer_percent, offer_places from public.settings");
    expect(settings.rows).toEqual([{ monthly_price_paise: 99900, offer_percent: 20, offer_places: 20 }]);
    const invoices = await old.query("select amount_paise, list_price_paise, discount_percent from public.invoices");
    expect(invoices.rows).toEqual([{ amount_paise: 99900, list_price_paise: 99900, discount_percent: 0 }]);
    expect((await old.query("select offer from public.client_overview")).rows).toEqual([{ offer: false }]);
    await old.close();
  }, 60_000);
});

describe("access", () => {
  it("signed out: reads nothing and calls nothing", async () => {
    await as("anon", null, async () => {
      for (const table of ["clients", "invoices", "settings", "staff", "events", "client_overview"]) {
        expect((await attempt(`select * from public.${table} limit 1`)).ok, table).toBe(false);
      }
      expect((await attempt("select public.licence_status($1)", [hash])).ok).toBe(false);
      expect((await attempt("select public.invoice_for_payment(gen_random_uuid(), 'x')")).ok).toBe(false);
    });
  });
  it("signed in without a staff row: sees nothing and can't pay or mark", async () => {
    await as("authenticated", stranger, async () => {
      expect((await attempt("select * from public.clients")).rows).toHaveLength(0);
      expect((await attempt("select * from public.client_overview")).rows).toHaveLength(0);
      expect((await attempt("insert into public.clients (name) values ('Mine')")).ok).toBe(false);
      expect((await attempt("select public.claim_invoice_paid(gen_random_uuid(), 'x', '123456789012')")).ok).toBe(
        false
      );
    });
  });
  it("staff can't delete clients or invoices", async () => {
    await as("authenticated", admin, async () => {
      expect((await attempt("delete from public.clients")).ok).toBe(false);
      expect((await attempt("delete from public.invoices")).ok).toBe(false);
    });
  });
  it("every table has row-level security", async () => {
    const unprotected = await attempt(
      "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity"
    );
    expect(unprotected.rows).toEqual([]);
  });
});
