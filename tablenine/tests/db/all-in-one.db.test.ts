import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Database tests for rooms, bills and stock, run against a local Supabase only:
 *   TABLENINE_TEST_DB_URL, TABLENINE_TEST_API_URL, TABLENINE_TEST_SECRET_KEY and TABLENINE_TEST_PUBLISHABLE_KEY,
 *   all from `npx supabase status`
 * Skipped without them, so `npm test` needs no database. Refuses any host that isn't this computer.
 */
const dbUrl = process.env.TABLENINE_TEST_DB_URL ?? "";
const apiUrl = process.env.TABLENINE_TEST_API_URL ?? "";
const secretKey = process.env.TABLENINE_TEST_SECRET_KEY ?? "";
const publishableKey = process.env.TABLENINE_TEST_PUBLISHABLE_KEY ?? "";
const local = (url: string) => /^[a-z]+:\/\/([^@/]*@)?(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url);
const enabled = Boolean(dbUrl && apiUrl && secretKey && publishableKey && local(dbUrl) && local(apiUrl));

const run = Date.now().toString(36);
const password = `Test-${run}-pass-9`;
const menu = {
  paneer: "de100000-0000-4000-8000-000000000001",
  naan: "de100000-0000-4000-8000-000000000009",
  lassi: "de100000-0000-4000-8000-000000000015"
};

let pool: pg.Pool;
let admin: SupabaseClient;
const users: Record<"kitchen" | "cashier" | "manager", { id: string; client: SupabaseClient }> = {} as never;
const rooms: string[] = [];
let tableId = "";
let otherTableId = "";

async function q<T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await pool.query<T>(sql, params)).rows;
}

async function one<T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const rows = await q<T>(sql, params);
  if (!rows[0]) throw new Error(`No row: ${sql}`);
  return rows[0];
}

async function fails(sql: string, params: unknown[], message: RegExp) {
  await expect(pool.query(sql, params)).rejects.toThrow(message);
}

type Line = { item: string; quantity: number; price?: number };

/** An order as the server writes it (no signed-in user), with its dishes. */
async function newOrder(
  place: string,
  method: string,
  lines: Line[] = [{ item: menu.naan, quantity: 1 }],
  stay?: string
) {
  const subtotal = lines.reduce((sum, line) => sum + (line.price ?? 6500) * line.quantity, 0);
  const tax = Math.round(subtotal * 0.05);
  const { label } = await one<{ label: string }>("select label from public.dining_tables where id = $1", [place]);
  const { id } = await one<{ id: string }>(
    `insert into public.orders (table_id, table_label, payment_method, subtotal_paise, tax_paise, total_paise, stay_id)
     values ($1, $2, $3::public.payment_method, $4, $5, $6, $7) returning id`,
    [place, label, method, subtotal, tax, subtotal + tax, stay ?? null]
  );
  for (const line of lines)
    await q(
      `insert into public.order_items (order_id, menu_item_id, name, veg, unit_price_paise, quantity)
       values ($1, $2, 'Dish', true, $3, $4)`,
      [id, line.item, line.price ?? 6500, line.quantity]
    );
  return id;
}

/** A check-in at a room price per night; 0 by default, so only the room charge tests put the room on the bill. */
async function openStay(room: string, ratePaise = 0) {
  return one<{ stay_id: string; pin: string }>("select * from public.open_stay($1, 'Test Guest', '', null, $2)", [
    room,
    ratePaise
  ]);
}

type StayInvoice = {
  kind: string;
  subtotal_paise: number;
  tax_paise: number;
  tax_percent: string | null;
  total_paise: number;
  room_nights: number | null;
  room_rate_paise: number | null;
  room_charge_paise: number;
  room_tax_percent: string | null;
  room_tax_paise: number;
};

async function stayInvoice(invoiceId: string) {
  return one<StayInvoice>(
    `select kind, subtotal_paise, tax_paise, tax_percent, total_paise, room_nights, room_rate_paise, room_charge_paise,
            room_tax_percent, room_tax_paise
       from public.invoices where id = $1`,
    [invoiceId]
  );
}

async function savedRecipe(menuItem: string) {
  const lines = await q<{ stock_item_id: string; quantity: string }>(
    "select stock_item_id, quantity from public.recipe_lines where menu_item_id = $1",
    [menuItem]
  );
  return JSON.stringify(lines.map((line) => ({ stock_item_id: line.stock_item_id, quantity: Number(line.quantity) })));
}

async function signedIn(role: "kitchen" | "cashier" | "manager") {
  const email = `${role}-${run}@tablenine.test`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("No user");
  const id = created.data.user.id;
  await q("insert into public.staff (user_id, name, role) values ($1, $2, $3::public.staff_role)", [id, role, role]);
  const client = createClient(apiUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { id, client };
}

describe.skipIf(!enabled)("rooms, bills and stock in the database", () => {
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: dbUrl, max: 12 });
    admin = createClient(apiUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
    for (const n of [1, 2, 3, 4, 5]) {
      const { id } = await one<{ id: string }>(
        "insert into public.dining_tables (label, room, position) values ($1, true, 900) returning id",
        [`R${n}-${run}`.slice(0, 30)]
      );
      rooms.push(id);
    }
    tableId = (await one<{ id: string }>("select id from public.dining_tables where code = 'de3000000000000000000001'"))
      .id;
    otherTableId = (
      await one<{ id: string }>("select id from public.dining_tables where code = 'de3000000000000000000002'")
    ).id;
    users.kitchen = await signedIn("kitchen");
    users.cashier = await signedIn("cashier");
    users.manager = await signedIn("manager");
  }, 60_000);

  afterAll(async () => {
    if (!pool) return;
    for (const user of Object.values(users)) if (user?.id) await admin.auth.admin.deleteUser(user.id);
    await pool.end();
  });

  describe("who may call what", () => {
    const serverOnly = [
      "public.settle_orders(uuid[], text, integer, uuid)",
      "public.open_stay(uuid, text, text, uuid, integer)",
      "public.reset_stay_pin(uuid)",
      "public.check_stay_pin(uuid, text)",
      "public.close_stay(uuid, text, integer, uuid, integer, integer)",
      "public.stay_nights(timestamptz, timestamptz)",
      "public.void_invoice(uuid, text, uuid)",
      "public.set_invoice_paid_via(uuid, text, uuid)",
      "public.create_invoice(text, uuid, text, boolean, text, integer, integer, integer, numeric, integer, text, uuid)",
      "public.new_pin()",
      "public.invoice_fy(timestamptz)",
      "public.record_stock(uuid, text, numeric, integer, text, uuid)",
      "public.set_recipe(uuid, jsonb)",
      "public.stock_sync_menu(uuid)"
    ];

    it("keeps every billing, room and stock function away from guests and staff sign-ins", async () => {
      for (const fn of serverOnly)
        for (const role of ["anon", "authenticated"]) {
          const { allowed } = await one<{ allowed: boolean }>(
            "select has_function_privilege($1, $2, 'execute') as allowed",
            [role, fn]
          );
          expect({ fn, role, allowed }).toEqual({ fn, role, allowed: false });
        }
    });

    it("refuses those functions through the API for a manager's sign-in", async () => {
      const { error } = await users.manager.client.rpc("open_stay", {
        p_table: rooms[0],
        p_guest: "X",
        p_phone: "",
        p_by: null
      });
      expect(error).not.toBeNull();
      const pin = await users.manager.client.rpc("check_stay_pin", { p_table: rooms[0], p_guess: "0000" });
      expect(pin.error).not.toBeNull();
    });

    it("lets the front desk read stays and bills, and not the kitchen", async () => {
      const stay = await openStay(rooms[4]);
      const kitchen = await users.kitchen.client.from("stays").select("id");
      expect(kitchen.data ?? []).toEqual([]);
      const cashier = await users.cashier.client.from("stays").select("id").eq("id", stay.stay_id);
      expect(cashier.data).toHaveLength(1);
      const kitchenBills = await users.kitchen.client.from("invoices").select("id").limit(1);
      expect(kitchenBills.data ?? []).toEqual([]);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });

    it("never shows PINs, counters or share tokens to any sign-in", async () => {
      for (const table of ["stay_pins", "invoice_counters", "invoice_access"]) {
        const { data, error } = await users.manager.client.from(table).select("*").limit(1);
        expect({ table, rows: data?.length ?? 0, refused: Boolean(error) }).toEqual({ table, rows: 0, refused: true });
      }
    });

    it("refuses direct writes to bills, stays and stock from any sign-in", async () => {
      const client = users.manager.client;
      const attempts = [
        client
          .from("invoices")
          .insert({ number: "X1", fy: "26-27", kind: "order", subtotal_paise: 1, total_paise: 1, paid_via: "cash" }),
        client.from("stays").insert({ table_id: rooms[1], room_label: "x", guest_name: "x" }),
        client.from("stock_items").insert({ name: `Hack ${run}`, unit: "pcs" }),
        client.from("stock_movements").insert({ stock_item_id: rooms[0], change: 5, reason: "purchase" }),
        client.from("recipe_lines").insert({ menu_item_id: menu.naan, stock_item_id: rooms[0], quantity: 1 })
      ];
      for (const attempt of attempts) expect((await attempt).error).not.toBeNull();
    });
  });

  describe("staff changing orders directly", () => {
    it("lets the kitchen mark a counter order paid, which makes its bill", async () => {
      const id = await newOrder(tableId, "counter");
      const { error } = await users.kitchen.client
        .from("orders")
        .update({ payment_status: "paid", paid_via: "card" })
        .eq("id", id);
      expect(error).toBeNull();
      const order = await one<{ invoice_id: string; paid_via: string }>(
        "select invoice_id, paid_via from public.orders where id = $1",
        [id]
      );
      expect(order.paid_via).toBe("card");
      const invoice = await one<{ number: string; kind: string; created_by: string }>(
        "select number, kind, created_by from public.invoices where id = $1",
        [order.invoice_id]
      );
      expect(invoice.kind).toBe("order");
      expect(invoice.created_by).toBe(users.kitchen.id);
      expect(invoice.number).toMatch(/^INV\/\d{2}-\d{2}\/\d{5}$/);
    });

    it("refuses the kitchen and cashier any change to bill, room or money columns", async () => {
      const id = await newOrder(tableId, "counter");
      const { invoice } = await one<{ invoice: string }>("select id as invoice from public.invoices limit 1");
      const changes: Record<string, unknown>[] = [
        { invoice_id: invoice },
        { paid_via: "card" },
        { room: true },
        { source: "staff" },
        { tax_percent: 0 },
        { total_paise: 1 },
        { payment_method: "room" },
        { stay_id: null, room: true }
      ];
      for (const role of ["kitchen", "cashier"] as const)
        for (const change of changes) {
          const { error } = await users[role].client.from("orders").update(change).eq("id", id);
          expect({ role, change, refused: Boolean(error) }).toEqual({ role, change, refused: true });
        }
    });

    it("refuses even a manager's sign-in moving orders onto bills or room bills", async () => {
      const id = await newOrder(tableId, "counter");
      const { invoice } = await one<{ invoice: string }>("select id as invoice from public.invoices limit 1");
      for (const change of [{ invoice_id: invoice }, { payment_method: "room" }, { room: true }, { paid_via: "upi" }]) {
        const { error } = await users.manager.client.from("orders").update(change).eq("id", id);
        expect({ change, refused: Boolean(error) }).toEqual({ change, refused: true });
      }
    });

    it("never lets a room-bill order be marked paid on its own", async () => {
      const stay = await openStay(rooms[0]);
      const id = await newOrder(rooms[0], "room", undefined, stay.stay_id);
      const { error } = await users.manager.client.from("orders").update({ payment_status: "paid" }).eq("id", id);
      expect(error?.message).toMatch(/paid at checkout|billing and rooms/);
      await fails("update public.orders set payment_status = 'paid' where id = $1", [id], /paid at checkout/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });
  });

  describe("stays", () => {
    it("allows one open stay per room, and a new one after checkout", async () => {
      const stay = await openStay(rooms[1]);
      expect(stay.pin).toMatch(/^\d{4}$/);
      await fails("select * from public.open_stay($1, 'B', '', null)", [rooms[1]], /already checked in/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
      const again = await openStay(rooms[1]);
      expect(again.stay_id).not.toBe(stay.stay_id);
      await q("select public.close_stay($1, 'cash', 0, null)", [again.stay_id]);
    });

    it("refuses a stay on a table that isn't a room", async () => {
      await fails("select * from public.open_stay($1, 'B', '', null)", [tableId], /isn't set up/);
    });

    it("checks PINs, locks after five wrong tries and unlocks with a new PIN", async () => {
      expect(await one("select * from public.check_stay_pin($1, '1234')", [rooms[2]])).toMatchObject({
        result: "none"
      });
      const stay = await openStay(rooms[2]);
      expect(await one("select * from public.check_stay_pin($1, $2)", [rooms[2], stay.pin])).toEqual({
        result: "ok",
        stay_id: stay.stay_id,
        generation: 1
      });
      const wrong = stay.pin === "0000" ? "1111" : "0000";
      for (let n = 0; n < 4; n += 1)
        expect((await one("select * from public.check_stay_pin($1, $2)", [rooms[2], wrong])).result).toBe("wrong");
      expect((await one("select * from public.check_stay_pin($1, $2)", [rooms[2], wrong])).result).toBe("locked");
      expect((await one("select * from public.check_stay_pin($1, $2)", [rooms[2], stay.pin])).result).toBe("locked");
      const { pin } = await one<{ pin: string }>("select public.reset_stay_pin($1) as pin", [stay.stay_id]);
      expect(await one("select * from public.check_stay_pin($1, $2)", [rooms[2], pin])).toEqual({
        result: "ok",
        stay_id: stay.stay_id,
        generation: 2
      });
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
      expect((await one("select * from public.check_stay_pin($1, $2)", [rooms[2], pin])).result).toBe("none");
      expect(await q("select 1 from public.stay_pins where stay_id = $1", [stay.stay_id])).toHaveLength(0);
    });

    it("counts parallel wrong guesses exactly", async () => {
      const stay = await openStay(rooms[3]);
      const wrong = stay.pin === "0000" ? "1111" : "0000";
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          pool.query<{ result: string }>("select * from public.check_stay_pin($1, $2)", [rooms[3], wrong])
        )
      );
      const counts = results.map((r) => r.rows[0]?.result);
      expect(counts.filter((r) => r === "wrong")).toHaveLength(4);
      expect(counts.filter((r) => r === "locked")).toHaveLength(8);
      expect(
        (await one("select wrong_tries from public.stay_pins where stay_id = $1", [stay.stay_id])).wrong_tries
      ).toBe(5);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });
  });

  describe("room orders", () => {
    it("refuses a room-bill order without the room's open stay", async () => {
      const stay = await openStay(rooms[0]);
      const other = await openStay(rooms[1]);
      await expect(newOrder(rooms[0], "room")).rejects.toThrow(/orders_room_needs_stay|check constraint/);
      await expect(newOrder(rooms[0], "room", undefined, other.stay_id)).rejects.toThrow(/not checked in/);
      await expect(newOrder(tableId, "room")).rejects.toThrow(/Only room orders|orders_room_needs_stay/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
      await expect(newOrder(rooms[0], "room", undefined, stay.stay_id)).rejects.toThrow(/not checked in/);
      await q("select public.close_stay($1, 'cash', 0, null)", [other.stay_id]);
    });

    it("takes the room flag from the place, not the request", async () => {
      const { id } = await one<{ id: string }>(
        `insert into public.orders (table_id, table_label, payment_method, subtotal_paise, total_paise, room)
         values ($1, '1', 'counter', 100, 100, true) returning id`,
        [tableId]
      );
      expect((await one("select room, tax_percent from public.orders where id = $1", [id])).room).toBe(false);
    });

    it("settles the room bill at checkout, once, with one bill", async () => {
      const stay = await openStay(rooms[0]);
      const a = await newOrder(rooms[0], "room", [{ item: menu.naan, quantity: 2 }], stay.stay_id);
      const b = await newOrder(rooms[0], "room", [{ item: menu.lassi, quantity: 1, price: 9900 }], stay.stay_id);
      const cancelled = await newOrder(rooms[0], "room", undefined, stay.stay_id);
      await q("update public.orders set status = 'cancelled' where id = $1", [cancelled]);
      const paidNow = await newOrder(rooms[0], "upi", undefined, stay.stay_id);
      await q("update public.orders set payment_status = 'paid' where id = $1", [paidNow]);

      const results = await Promise.allSettled([
        pool.query("select public.close_stay($1, 'card', 0, null) as id", [stay.stay_id]),
        pool.query("select public.close_stay($1, 'card', 0, null) as id", [stay.stay_id])
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const invoice = await one<{ id: string; total_paise: number; kind: string; paid_via: string }>(
        "select i.id, i.total_paise, i.kind, i.paid_via from public.invoices i join public.stays s on s.invoice_id = i.id where s.id = $1",
        [stay.stay_id]
      );
      const expected = await one<{ total: string }>(
        "select sum(total_paise) as total from public.orders where id = any($1)",
        [[a, b]]
      );
      expect(invoice).toMatchObject({ kind: "stay", paid_via: "card", total_paise: Number(expected.total) });
      const rows = await q<{ id: string; invoice_id: string | null; payment_status: string }>(
        "select id, invoice_id, payment_status from public.orders where stay_id = $1",
        [stay.stay_id]
      );
      const byId = new Map(rows.map((row) => [row.id, row]));
      expect(byId.get(a)).toMatchObject({ invoice_id: invoice.id, payment_status: "paid" });
      expect(byId.get(b)).toMatchObject({ invoice_id: invoice.id, payment_status: "paid" });
      expect(byId.get(cancelled)?.invoice_id).toBeNull();
      expect(byId.get(paidNow)?.invoice_id).not.toBe(invoice.id);
    });

    it("refuses a checkout discount bigger than the bill", async () => {
      const stay = await openStay(rooms[0]);
      await newOrder(rooms[0], "room", undefined, stay.stay_id);
      await fails("select public.close_stay($1, 'cash', 999999, null)", [stay.stay_id], /more than the food bill/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });
  });

  describe("room charges", () => {
    it("counts nights by India calendar dates, at least one", async () => {
      const nights = async (from: string, to: string) =>
        (await one<{ n: number }>("select public.stay_nights($1, $2) as n", [from, to])).n;
      expect(await nights("2026-12-19T04:30:00Z", "2026-12-19T12:00:00Z")).toBe(1);
      expect(await nights("2026-12-19T18:00:00Z", "2026-12-19T19:00:00Z")).toBe(1);
      expect(await nights("2026-12-19T04:30:00Z", "2026-12-21T03:30:00Z")).toBe(2);
      expect(await nights("2026-03-31T10:00:00Z", "2026-04-01T10:00:00Z")).toBe(1);
    });

    it("starts check-in from the default price, keeps a custom one and refuses a bad one", async () => {
      const { room_rate_paise: defaultRate } = await one<{ room_rate_paise: number }>(
        "select room_rate_paise from public.settings where id"
      );
      const plain = await one<{ stay_id: string }>("select * from public.open_stay($1, 'G', '', null)", [rooms[0]]);
      expect(
        (await one("select room_rate_paise from public.stays where id = $1", [plain.stay_id])).room_rate_paise
      ).toBe(defaultRate);
      await q("select public.close_stay($1, 'cash', 0, null, 1, 0)", [plain.stay_id]);
      const custom = await openStay(rooms[0], 250000);
      expect(
        (await one("select room_rate_paise from public.stays where id = $1", [custom.stay_id])).room_rate_paise
      ).toBe(250000);
      await q("select public.close_stay($1, 'cash', 0, null, 1, 0)", [custom.stay_id]);
      await fails("select * from public.open_stay($1, 'G', '', null, -1)", [rooms[0]], /room price/);
      await fails("select * from public.open_stay($1, 'G', '', null, 10000001)", [rooms[0]], /room price/);
    });

    it("puts the nights and the room tax on the checkout bill beside the food", async () => {
      const { room_tax_percent } = await one<{ room_tax_percent: string }>(
        "select room_tax_percent from public.settings where id"
      );
      const stay = await openStay(rooms[0], 100000);
      await q("update public.stays set opened_at = now() - interval '2 days' where id = $1", [stay.stay_id]);
      await newOrder(rooms[0], "room", [{ item: menu.naan, quantity: 2 }], stay.stay_id);
      const { id } = await one<{ id: string }>("select public.close_stay($1, 'upi', 0, null) as id", [stay.stay_id]);
      const roomTax = Math.round((200000 * Number(room_tax_percent)) / 100);
      expect(await stayInvoice(id)).toMatchObject({
        kind: "stay",
        subtotal_paise: 13000,
        tax_paise: 650,
        room_nights: 2,
        room_rate_paise: 100000,
        room_charge_paise: 200000,
        room_tax_paise: roomTax,
        total_paise: 13650 + 200000 + roomTax
      });
    });

    it("lets checkout change the nights and price, and bills a room with no food", async () => {
      const stay = await openStay(rooms[0], 150000);
      const { id } = await one<{ id: string }>("select public.close_stay($1, 'cash', 0, null, 3, 120000) as id", [
        stay.stay_id
      ]);
      const invoice = await stayInvoice(id);
      expect(invoice).toMatchObject({
        kind: "stay",
        subtotal_paise: 0,
        tax_paise: 0,
        tax_percent: null,
        room_nights: 3,
        room_rate_paise: 120000,
        room_charge_paise: 360000
      });
      expect(invoice.total_paise).toBe(360000 + invoice.room_tax_paise);
    });

    it("keeps the room off the bill at a price of 0", async () => {
      const empty = await openStay(rooms[0]);
      const none = await one<{ id: string | null }>("select public.close_stay($1, 'cash', 0, null) as id", [
        empty.stay_id
      ]);
      expect(none.id).toBeNull();
      const stay = await openStay(rooms[0]);
      await newOrder(rooms[0], "room", undefined, stay.stay_id);
      const { id } = await one<{ id: string }>("select public.close_stay($1, 'cash', 0, null) as id", [stay.stay_id]);
      expect(await stayInvoice(id)).toMatchObject({
        room_nights: null,
        room_rate_paise: null,
        room_charge_paise: 0,
        room_tax_paise: 0,
        total_paise: 6825
      });
    });

    it("refuses bad nights, bad prices and a discount with no food", async () => {
      const stay = await openStay(rooms[0], 100000);
      await fails("select public.close_stay($1, 'cash', 0, null, 0)", [stay.stay_id], /nights stayed/);
      await fails("select public.close_stay($1, 'cash', 0, null, 366)", [stay.stay_id], /nights stayed/);
      await fails("select public.close_stay($1, 'cash', 0, null, null, -1)", [stay.stay_id], /room price/);
      await fails("select public.close_stay($1, 'cash', 100, null)", [stay.stay_id], /no food/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });

    it("refuses a bill whose room charge doesn't add up", async () => {
      await fails(
        `insert into public.invoices (number, fy, kind, subtotal_paise, total_paise, paid_via, room_nights, room_rate_paise,
           room_charge_paise) values ('TX1', '26-27', 'stay', 0, 1, 'cash', 2, 100, 999)`,
        [],
        /invoices_room_charge_check/
      );
    });
  });

  describe("settling table bills", () => {
    it("puts one table's orders on one bill and refuses doing it twice", async () => {
      const a = await newOrder(otherTableId, "counter");
      const b = await newOrder(otherTableId, "upi");
      const results = await Promise.allSettled([
        pool.query("select public.settle_orders($1, 'cash', 0, null)", [[a, b]]),
        pool.query("select public.settle_orders($1, 'cash', 0, null)", [[a, b]])
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rows = await q<{ invoice_id: string }>("select invoice_id from public.orders where id = any($1)", [[a, b]]);
      expect(new Set(rows.map((row) => row.invoice_id)).size).toBe(1);
      expect((await one("select kind from public.invoices where id = $1", [rows[0]?.invoice_id])).kind).toBe("table");
    });

    it("refuses orders from two places, room-bill orders and online payments in progress", async () => {
      const a = await newOrder(tableId, "counter");
      const b = await newOrder(otherTableId, "counter");
      await fails("select public.settle_orders($1, 'cash', 0, null)", [[a, b]], /one place/);
      const online = await newOrder(tableId, "online");
      await fails("select public.settle_orders($1, 'cash', 0, null)", [[online]], /paying online/);
      const stay = await openStay(rooms[0]);
      const room = await newOrder(rooms[0], "room", undefined, stay.stay_id);
      await fails("select public.settle_orders($1, 'cash', 0, null)", [[room]], /room bill/);
      await fails("select public.settle_orders($1, 'online', 0, null)", [[a]], /how the bill was paid/);
      await fails("select public.settle_orders($1, 'cash', -1, null)", [[a]], /negative/);
      await fails("select public.settle_orders($1, 'cash', 0, null)", [[a, a]], /Choose the orders/);
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });

    it("works tax again after a discount", async () => {
      const a = await newOrder(tableId, "counter", [{ item: menu.naan, quantity: 2, price: 10000 }]);
      const id = (await one<{ id: string }>("select public.settle_orders($1, 'upi', 5000, null) as id", [[a]])).id;
      const invoice = await one(
        "select subtotal_paise, discount_paise, tax_paise, total_paise from public.invoices where id = $1",
        [id]
      );
      expect(invoice).toEqual({ subtotal_paise: 20000, discount_paise: 5000, tax_paise: 750, total_paise: 15750 });
    });
  });

  describe("bill numbers", () => {
    it("never repeats or skips under parallel payments", async () => {
      const ids = await Promise.all(Array.from({ length: 25 }, () => newOrder(otherTableId, "counter")));
      await Promise.all(
        ids.map((id) => pool.query("update public.orders set payment_status = 'paid' where id = $1", [id]))
      );
      const rows = await q<{ number: string }>(
        "select i.number from public.orders o join public.invoices i on i.id = o.invoice_id where o.id = any($1)",
        [ids]
      );
      const seqs = rows.map((row) => Number(row.number.split("/")[2])).sort((x, y) => x - y);
      expect(new Set(seqs).size).toBe(25);
      expect((seqs.at(-1) ?? 0) - (seqs[0] ?? 0)).toBe(24);
    });

    it("keeps numbering past 99999 bills in a year", async () => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(
          "insert into public.invoice_counters (fy, last) values (public.invoice_fy(now()), 99999) on conflict (fy) do update set last = 99999"
        );
        const { rows } = await client.query<{ id: string }>(
          "insert into public.orders (table_id, table_label, payment_method, subtotal_paise, total_paise) values ($1, '1', 'counter', 100, 100) returning id",
          [tableId]
        );
        await client.query("update public.orders set payment_status = 'paid' where id = $1", [rows[0]?.id]);
        const numbers = await client.query<{ number: string }>(
          "select i.number from public.orders o join public.invoices i on i.id = o.invoice_id where o.id = $1",
          [rows[0]?.id]
        );
        expect(numbers.rows[0]?.number).toMatch(/\/100000$/);
      } finally {
        await client.query("rollback");
        client.release();
      }
    });

    it("voids a bill once, with a reason, and keeps its number", async () => {
      const a = await newOrder(tableId, "counter");
      const id = (await one<{ id: string }>("select public.settle_orders($1, 'cash', 0, null) as id", [[a]])).id;
      await fails("select public.void_invoice($1, '  ', null)", [id], /why/);
      await q("select public.void_invoice($1, 'Wrong table', null)", [id]);
      await expect(pool.query("select public.void_invoice($1, 'Again', null)", [id])).rejects.toThrow();
      await fails("select public.set_invoice_paid_via($1, 'card', null)", [id], /can't be changed/);
      expect(
        (await one("select voided_at is not null as voided from public.invoices where id = $1", [id])).voided
      ).toBe(true);
    });
  });

  describe("cancelling and recording payments", () => {
    it("keeps an order's place and amounts fixed for every staff role, managers included", async () => {
      const id = await newOrder(tableId, "counter");
      const changes = [
        { subtotal_paise: 1, tax_paise: 0, total_paise: 1 },
        { discount_paise: 100 },
        { offer_text: "Free" },
        { number: 9999 },
        { table_id: otherTableId },
        { table_label: "Elsewhere" }
      ];
      for (const role of ["manager", "cashier", "kitchen"] as const)
        for (const change of changes) {
          const { error } = await users[role].client.from("orders").update(change).eq("id", id);
          expect({ role, change, refused: Boolean(error) }).toEqual({ role, change, refused: true });
        }
      const row = await one<{ total_paise: number; number: number }>(
        "select total_paise, number from public.orders where id = $1",
        [id]
      );
      expect(row.total_paise).toBe(6825);
    });

    it("stops kitchen and front desk moving a served order back, and marking a cancelled one paid", async () => {
      const served = await newOrder(tableId, "counter");
      await q("update public.orders set status = 'served' where id = $1", [served]);
      for (const role of ["kitchen", "cashier"] as const) {
        const back = await users[role].client.from("orders").update({ status: "ready" }).eq("id", served);
        expect(back.error?.message).toMatch(/Only a manager/);
      }
      const manager = await users.manager.client.from("orders").update({ status: "ready" }).eq("id", served);
      expect(manager.error).toBeNull();

      const cancelled = await newOrder(tableId, "counter");
      await q("update public.orders set status = 'cancelled' where id = $1", [cancelled]);
      for (const role of ["kitchen", "cashier", "manager"] as const) {
        const { error } = await users[role].client
          .from("orders")
          .update({ payment_status: "paid", paid_via: "cash" })
          .eq("id", cancelled);
        expect({ role, refused: Boolean(error) }).toEqual({ role, refused: true });
      }
      expect((await one("select invoice_id from public.orders where id = $1", [cancelled])).invoice_id).toBeNull();
    });

    it("records the first way a bill was paid when a manager changes it", async () => {
      const a = await newOrder(tableId, "counter");
      const id = (await one<{ id: string }>("select public.settle_orders($1, 'cash', 0, null) as id", [[a]])).id;
      await q("select public.set_invoice_paid_via($1, 'upi', $2)", [id, users.manager.id]);
      await q("select public.set_invoice_paid_via($1, 'card', $2)", [id, users.manager.id]);
      const bill = await one("select paid_via, paid_via_was, paid_via_changed_by from public.invoices where id = $1", [
        id
      ]);
      expect(bill).toEqual({ paid_via: "card", paid_via_was: "cash", paid_via_changed_by: users.manager.id });
      expect((await one("select paid_via from public.orders where id = $1", [a])).paid_via).toBe("card");
    });

    it("shows purchase costs in the stock log to managers only", async () => {
      await q(
        "insert into public.stock_movements (stock_item_id, change, reason, cost_paise) select id, 1, 'purchase', 5000 from public.stock_items limit 1"
      );
      for (const role of ["kitchen", "cashier"] as const) {
        const { data } = await users[role].client.from("stock_movements").select("id");
        expect({ role, rows: data?.length ?? 0 }).toEqual({ role, rows: 0 });
      }
      const { data } = await users.manager.client.from("stock_movements").select("id");
      expect(data?.length ?? 0).toBeGreaterThan(0);
    });

    it("lets the kitchen cancel a new order, recording who did it", async () => {
      const id = await newOrder(tableId, "counter");
      const { error } = await users.kitchen.client.from("orders").update({ status: "cancelled" }).eq("id", id);
      expect(error).toBeNull();
      const row = await one<{ cancelled_by: string; cancelled_at: string | null }>(
        "select cancelled_by, cancelled_at from public.orders where id = $1",
        [id]
      );
      expect(row.cancelled_by).toBe(users.kitchen.id);
      expect(row.cancelled_at).not.toBeNull();
    });

    it("keeps served, paid and cancelled orders for managers to cancel or bring back", async () => {
      const served = await newOrder(tableId, "counter");
      await q("update public.orders set status = 'served' where id = $1", [served]);
      const paid = await newOrder(tableId, "counter");
      await q("update public.orders set payment_status = 'paid' where id = $1", [paid]);
      const cancelled = await newOrder(tableId, "counter");
      await q("update public.orders set status = 'cancelled' where id = $1", [cancelled]);
      const stay = await openStay(rooms[0]);
      const roomServed = await newOrder(rooms[0], "room", undefined, stay.stay_id);
      await q("update public.orders set status = 'served' where id = $1", [roomServed]);
      for (const role of ["kitchen", "cashier"] as const) {
        for (const id of [served, paid, roomServed]) {
          const { error } = await users[role].client.from("orders").update({ status: "cancelled" }).eq("id", id);
          expect({ role, id, refused: Boolean(error) }).toEqual({ role, id, refused: true });
        }
        const back = await users[role].client.from("orders").update({ status: "placed" }).eq("id", cancelled);
        expect(back.error?.message).toMatch(/Only a manager/);
      }
      const forged = await users.kitchen.client
        .from("orders")
        .update({ cancelled_at: null, cancelled_by: null })
        .eq("id", cancelled);
      expect(forged.error).not.toBeNull();
      const manager = await users.manager.client.from("orders").update({ status: "cancelled" }).eq("id", roomServed);
      expect(manager.error).toBeNull();
      const restored = await users.manager.client.from("orders").update({ status: "served" }).eq("id", roomServed);
      expect(restored.error).toBeNull();
      expect((await one("select cancelled_at from public.orders where id = $1", [roomServed])).cancelled_at).toBeNull();
      await q("select public.close_stay($1, 'cash', 0, null)", [stay.stay_id]);
    });

    it("refuses staff recording a payment as online, and records staff-taken online orders as cash", async () => {
      const id = await newOrder(tableId, "counter");
      for (const role of ["cashier", "manager"] as const) {
        const { error } = await users[role].client
          .from("orders")
          .update({ payment_status: "paid", paid_via: "online" })
          .eq("id", id);
        expect({ role, refused: Boolean(error) }).toEqual({ role, refused: true });
      }
      const online = await newOrder(tableId, "online");
      await q("update public.orders set payment_status = 'failed' where id = $1", [online]);
      const { error } = await users.manager.client.from("orders").update({ payment_status: "paid" }).eq("id", online);
      expect(error).toBeNull();
      expect((await one("select paid_via from public.orders where id = $1", [online])).paid_via).toBe("cash");
    });
  });

  describe("stock", () => {
    it("takes stock for orders, gives it back on cancel and removal, and follows sold out", async () => {
      const { id: item } = await one<{ id: string }>(
        "insert into public.stock_items (name, unit, on_hand, mark_sold_out) values ($1, 'pcs', 10, true) returning id",
        [`Test paneer ${run}`]
      );
      const before = await savedRecipe(menu.paneer);
      await q("select public.set_recipe($1, $2::jsonb)", [
        menu.paneer,
        JSON.stringify([{ stock_item_id: item, quantity: 3 }])
      ]);
      const onHand = async () =>
        Number(
          (await one<{ on_hand: string }>("select on_hand from public.stock_items where id = $1", [item])).on_hand
        );
      const dish = async () =>
        one<{ available: boolean; stock_out: boolean }>(
          "select available, stock_out from public.menu_items where id = $1",
          [menu.paneer]
        );

      const first = await newOrder(tableId, "counter", [
        { item: menu.paneer, quantity: 1 },
        { item: menu.paneer, quantity: 1, price: 7000 }
      ]);
      expect(await onHand()).toBe(10);
      await q("update public.orders set status = 'preparing' where id = $1", [first]);
      expect(await onHand()).toBe(4);
      expect(
        await q("select 1 from public.stock_movements where order_id = $1 and stock_item_id = $2", [first, item])
      ).toHaveLength(1);
      await q("update public.orders set status = 'ready' where id = $1", [first]);
      expect(await onHand()).toBe(4);
      await q("update public.orders set status = 'cancelled' where id = $1", [first]);
      expect(await onHand()).toBe(10);
      await q("update public.orders set status = 'preparing' where id = $1", [first]);
      expect(await onHand()).toBe(4);
      await q("update public.orders set status = 'placed' where id = $1", [first]);
      expect(await onHand()).toBe(10);
      await q("update public.orders set status = 'served' where id = $1", [first]);
      expect(await onHand()).toBe(4);

      const junk = await Promise.all(
        [1, 2, 3].map(() => newOrder(tableId, "counter", [{ item: menu.paneer, quantity: 50 }]))
      );
      expect(await onHand()).toBe(4);
      expect(await dish()).toEqual({ available: true, stock_out: false });
      await q("delete from public.orders where id = any($1)", [junk]);

      const second = await newOrder(tableId, "counter", [{ item: menu.paneer, quantity: 2 }]);
      await q("update public.orders set status = 'preparing' where id = $1", [second]);
      expect(await onHand()).toBe(-2);
      expect(await dish()).toEqual({ available: false, stock_out: true });

      await q("delete from public.orders where id = $1", [second]);
      expect(await onHand()).toBe(4);
      expect(await dish()).toEqual({ available: true, stock_out: false });

      expect(
        Number(
          (await one<{ v: string }>("select public.record_stock($1, 'count', 0, null, 'count', null) as v", [item])).v
        )
      ).toBe(0);
      expect(await dish()).toEqual({ available: false, stock_out: true });
      await q("select public.record_stock($1, 'purchase', 6, 50000, 'bought', null)", [item]);
      expect(await onHand()).toBe(6);
      expect(await dish()).toEqual({ available: true, stock_out: false });

      const log = await q<{ change: string; reason: string }>(
        "select change, reason from public.stock_movements where stock_item_id = $1 order by id",
        [item]
      );
      const total = log.reduce((sum, move) => sum + Number(move.change), 10);
      expect(total).toBe(6);

      await q("select public.set_recipe($1, $2::jsonb)", [menu.paneer, before]);
      await q("delete from public.orders where id = $1", [first]);
      await q("delete from public.stock_items where id = $1", [item]);
    });

    it("leaves a dish the staff switched off alone after a restock", async () => {
      const { id: item } = await one<{ id: string }>(
        "insert into public.stock_items (name, unit, on_hand, mark_sold_out) values ($1, 'l', 5, true) returning id",
        [`Test milk ${run}`]
      );
      const before = await savedRecipe(menu.lassi);
      await q("select public.set_recipe($1, $2::jsonb)", [
        menu.lassi,
        JSON.stringify([{ stock_item_id: item, quantity: 0.25 }])
      ]);
      const dish = async () => one("select available, stock_out from public.menu_items where id = $1", [menu.lassi]);
      expect(await dish()).toEqual({ available: true, stock_out: false });
      const off = await users.kitchen.client.from("menu_items").update({ available: false }).eq("id", menu.lassi);
      expect(off.error).toBeNull();
      await q("select public.record_stock($1, 'count', 0, null, '', null)", [item]);
      await q("select public.record_stock($1, 'purchase', 5, null, '', null)", [item]);
      expect(await dish()).toEqual({ available: false, stock_out: false });
      const forged = await users.kitchen.client.from("menu_items").update({ stock_out: true }).eq("id", menu.lassi);
      expect(forged.error).not.toBeNull();
      await q("update public.menu_items set available = true where id = $1", [menu.lassi]);
      await q("select public.set_recipe($1, $2::jsonb)", [menu.lassi, before]);
      await q("delete from public.stock_items where id = $1", [item]);
    });
  });
});
