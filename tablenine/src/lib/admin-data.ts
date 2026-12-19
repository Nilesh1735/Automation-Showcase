import "server-only";
import { indiaDate, indiaDayRange, roomCharges, stayNights } from "@/lib/billing";
import { orderColumns } from "@/lib/columns";
import { readChoices } from "@/lib/core";
import { kitchenCounts, lastIndiaDays, salesByDay, topDishes } from "@/lib/dashboard";
import { getSettings, type Order } from "@/lib/data";
import type { PaidVia } from "@/lib/payments";
import { isLowStock, type StockUnit } from "@/lib/stock";
import { staffClient } from "@/lib/supabase/server";

/**
 * Reads for the front desk, billing and stock screens. Each page checks the staff role first; these read through the
 * staff's own session, so the database's policies apply as well (stays and bills are front desk only).
 */

export type Stay = {
  id: string;
  table_id: string;
  room_label: string;
  guest_name: string;
  guest_phone: string;
  opened_at: string;
  closed_at: string | null;
  invoice_id: string | null;
  /** The room price per night entered at check-in. 0 keeps the room off the bill. */
  room_rate_paise: number;
};

export type Invoice = {
  id: string;
  number: string;
  fy: string;
  kind: "order" | "table" | "stay";
  stay_id: string | null;
  place_label: string;
  room: boolean;
  guest_name: string;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  tax_percent: number | null;
  total_paise: number;
  paid_via: PaidVia;
  created_at: string;
  voided_at: string | null;
  void_reason: string;
  /** How the bill was first recorded as paid, when a manager has changed it since. */
  paid_via_was: "cash" | "card" | "upi" | null;
  paid_via_changed_at: string | null;
  /** The room on a checkout bill: null nights and price, and 0 charge, when the room isn't on it. */
  room_nights: number | null;
  room_rate_paise: number | null;
  room_charge_paise: number;
  room_tax_percent: number | null;
  room_tax_paise: number;
};

export type RoomRow = {
  id: string;
  label: string;
  code: string;
  active: boolean;
  stay: Stay | null;
  /** Food on the open stay's room bill so far. */
  foodPaise: number;
  foodCount: number;
  /** The room so far: nights to today at the stay's price, and that with tax. */
  roomNights: number;
  roomPaise: number;
};

/** The room part of an open stay's bill if it checked out now. */
export type RoomCharge = ReturnType<typeof roomCharges> & { taxPercent: number };

export type StockItem = {
  id: string;
  name: string;
  unit: StockUnit;
  on_hand: number;
  reorder_level: number;
  mark_sold_out: boolean;
  active: boolean;
};

export type StockMove = {
  id: number;
  stock_item_id: string;
  change: number;
  reason: "order" | "purchase" | "waste" | "count";
  order_id: string | null;
  cost_paise: number | null;
  note: string;
  created_at: string;
};

export type RecipeLine = { stock_item_id: string; quantity: number };

const stayColumns =
  "id, table_id, room_label, guest_name, guest_phone, opened_at, closed_at, invoice_id, room_rate_paise";
const invoiceColumns =
  "id, number, fy, kind, stay_id, place_label, room, guest_name, subtotal_paise, discount_paise, tax_paise, tax_percent, total_paise, paid_via, created_at, voided_at, void_reason, paid_via_was, paid_via_changed_at, room_nights, room_rate_paise, room_charge_paise, room_tax_percent, room_tax_paise";

function fail(what: string): never {
  throw new Error(`Couldn't load ${what}.`);
}

function readInvoice(row: Record<string, unknown>): Invoice {
  const invoice = row as unknown as Invoice;
  return {
    ...invoice,
    tax_percent: invoice.tax_percent === null ? null : Number(invoice.tax_percent),
    room_tax_percent: invoice.room_tax_percent === null ? null : Number(invoice.room_tax_percent)
  };
}

/** What a stay's room comes to if it checks out at this moment. */
function roomChargeNow(stay: Stay, taxPercent: number): RoomCharge {
  return { ...roomCharges(stayNights(stay.opened_at, new Date()), stay.room_rate_paise, taxPercent), taxPercent };
}

function onRoomBill(order: Pick<Order, "payment_method" | "status" | "payment_status">) {
  return order.payment_method === "room" && order.status !== "cancelled" && order.payment_status !== "paid";
}

/** Every room with its open stay, if any, and what that stay owes so far. */
export async function listRooms(): Promise<RoomRow[]> {
  const supabase = await staffClient();
  const [rooms, stays, settings] = await Promise.all([
    supabase.from("dining_tables").select("id, label, code, active").eq("room", true).order("position").order("label"),
    supabase.from("stays").select(stayColumns).is("closed_at", null),
    getSettings()
  ]);
  if (rooms.error || stays.error) fail("the rooms");
  const openStays = stays.data as Stay[];
  const stayIds = openStays.map((stay) => stay.id);
  const owed = new Map<string, { paise: number; count: number }>();
  if (stayIds.length > 0) {
    const { data, error } = await supabase
      .from("orders")
      .select("stay_id, total_paise, payment_method, status, payment_status")
      .in("stay_id", stayIds);
    if (error) fail("the room bills");
    for (const order of data) {
      if (!order.stay_id || !onRoomBill(order as Pick<Order, "payment_method" | "status" | "payment_status">)) continue;
      const entry = owed.get(order.stay_id) ?? { paise: 0, count: 0 };
      entry.paise += order.total_paise;
      entry.count += 1;
      owed.set(order.stay_id, entry);
    }
  }
  return rooms.data.map((room) => {
    const stay = openStays.find((open) => open.table_id === room.id) ?? null;
    const entry = stay ? owed.get(stay.id) : undefined;
    const roomCharge = stay ? roomChargeNow(stay, settings.room_tax_percent) : null;
    return {
      ...room,
      stay,
      foodPaise: entry?.paise ?? 0,
      foodCount: entry?.count ?? 0,
      roomNights: roomCharge?.nights ?? 0,
      roomPaise: roomCharge?.total ?? 0
    };
  });
}

/** A stay, the orders still on its room bill and the room so far: what checkout settles. */
export async function getStayBill(stayId: string) {
  if (!/^[0-9a-f-]{36}$/.test(stayId)) return null;
  const supabase = await staffClient();
  const [{ data: stay }, settings] = await Promise.all([
    supabase.from("stays").select(stayColumns).eq("id", stayId).maybeSingle(),
    getSettings()
  ]);
  if (!stay) return null;
  const { data, error } = await supabase
    .from("orders")
    .select(`${orderColumns}, tax_percent`)
    .eq("stay_id", stayId)
    .order("created_at", { ascending: true });
  if (error) fail("the room bill");
  const orders = data as unknown as (Order & { tax_percent: number | null })[];
  return {
    stay: stay as Stay,
    billed: orders.filter(onRoomBill),
    room: roomChargeNow(stay as Stay, settings.room_tax_percent)
  };
}

/**
 * Orders that still need paying at the desk, grouped by place: counter and UPI orders not yet paid, and online
 * orders whose payment failed. Room-bill orders are left out (checkout settles them), as are cancelled ones.
 */
export async function openBills() {
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("orders")
    .select(`${orderColumns}, table_id, tax_percent`)
    .is("invoice_id", null)
    .neq("status", "cancelled")
    .neq("payment_status", "paid")
    .neq("payment_method", "room")
    .order("created_at", { ascending: true })
    .limit(300);
  if (error) fail("the open bills");
  const orders = (data as unknown as (Order & { table_id: string | null; tax_percent: number | null })[]).filter(
    (order) => order.payment_method !== "online" || order.payment_status === "failed"
  );
  const groups = new Map<
    string,
    { key: string; label: string; pickup: boolean; room: boolean; orders: typeof orders }
  >();
  for (const order of orders) {
    const key = `${order.table_id ?? ""}|${order.table_label}`;
    const group = groups.get(key) ?? {
      key,
      label: order.table_label,
      pickup: order.pickup,
      room: order.room,
      orders: []
    };
    group.orders.push(order);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** The bills made on one India calendar day, newest first. Null for a malformed date. */
export async function invoicesForDay(day: string): Promise<Invoice[] | null> {
  const range = indiaDayRange(day);
  if (!range) return null;
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("invoices")
    .select(invoiceColumns)
    .gte("created_at", range.from)
    .lt("created_at", range.to)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) fail("the bills");
  return data.map(readInvoice);
}

export type DayReport = {
  count: number;
  voided: number;
  subtotal: number;
  discount: number;
  tax: number;
  roomCharge: number;
  roomTax: number;
  total: number;
  byPaidVia: Record<PaidVia, { count: number; total: number }>;
};

/** Sums of one day's bills, voided bills left out of the money. */
export function dayReport(invoices: Invoice[]): DayReport {
  const report: DayReport = {
    count: 0,
    voided: 0,
    subtotal: 0,
    discount: 0,
    tax: 0,
    roomCharge: 0,
    roomTax: 0,
    total: 0,
    byPaidVia: {
      cash: { count: 0, total: 0 },
      card: { count: 0, total: 0 },
      upi: { count: 0, total: 0 },
      online: { count: 0, total: 0 }
    }
  };
  for (const invoice of invoices) {
    if (invoice.voided_at) {
      report.voided += 1;
      continue;
    }
    report.count += 1;
    report.subtotal += invoice.subtotal_paise;
    report.discount += invoice.discount_paise;
    report.tax += invoice.tax_paise;
    report.roomCharge += invoice.room_charge_paise;
    report.roomTax += invoice.room_tax_paise;
    report.total += invoice.total_paise;
    const mode = report.byPaidVia[invoice.paid_via];
    if (mode) {
      mode.count += 1;
      mode.total += invoice.total_paise;
    }
  }
  return report;
}

/**
 * The owner's and manager's dashboard: today's takings and orders, what is waiting now (kitchen, unpaid bills, rooms),
 * the best sellers, stock running low and the last seven days. Read through the manager's own session.
 */
export async function dashboardData(now = new Date()) {
  const supabase = await staffClient();
  const today = indiaDate(now);
  const days = lastIndiaDays(today, 7);
  const week = indiaDayRange(days[0] ?? today);
  const day = indiaDayRange(today);
  if (!week || !day) fail("the dashboard");
  const [todayBills, weekBills, todayOrders, bills, rooms, stock] = await Promise.all([
    invoicesForDay(today),
    supabase
      .from("invoices")
      .select("created_at, total_paise, voided_at")
      .gte("created_at", week.from)
      .lt("created_at", day.to)
      .limit(5000),
    supabase
      .from("orders")
      .select("status, order_items(name, quantity)")
      .gte("created_at", day.from)
      .lt("created_at", day.to)
      .limit(2000),
    openBills(),
    listRooms(),
    stockList()
  ]);
  if (!todayBills || weekBills.error || todayOrders.error) fail("the dashboard");
  const activeRooms = rooms.filter((room) => room.active);
  return {
    today,
    report: dayReport(todayBills),
    week: salesByDay(weekBills.data, days),
    kitchen: kitchenCounts(todayOrders.data),
    topDishes: topDishes(todayOrders.data),
    unpaid: {
      places: bills.length,
      total: bills.reduce((sum, group) => sum + group.orders.reduce((s, order) => s + order.total_paise, 0), 0)
    },
    rooms: {
      total: activeRooms.length,
      occupied: activeRooms.filter((room) => room.stay).length,
      owed: activeRooms.reduce((sum, room) => sum + room.roomPaise + room.foodPaise, 0)
    },
    lowStock: stock.filter((item) => item.active && isLowStock(item))
  };
}

/** One bill with the orders it settled, for staff. */
export async function getInvoice(invoiceId: string) {
  if (!/^[0-9a-f-]{36}$/.test(invoiceId)) return null;
  const supabase = await staffClient();
  const { data: invoice } = await supabase.from("invoices").select(invoiceColumns).eq("id", invoiceId).maybeSingle();
  if (!invoice) return null;
  const { data: orders, error } = await supabase
    .from("orders")
    .select(orderColumns)
    .eq("invoice_id", invoiceId)
    .order("created_at", { ascending: true });
  if (error) fail("the bill");
  return { invoice: readInvoice(invoice), orders: orders as unknown as Order[] };
}

export async function stockList(): Promise<StockItem[]> {
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("stock_items")
    .select("id, name, unit, on_hand, reorder_level, mark_sold_out, active")
    .order("active", { ascending: false })
    .order("name");
  if (error) fail("the stock list");
  return data.map((item) => ({
    ...item,
    unit: item.unit as StockUnit,
    on_hand: Number(item.on_hand),
    reorder_level: Number(item.reorder_level)
  }));
}

/** The latest stock changes, all items or one. */
export async function stockLog(stockItemId?: string, limit = 100): Promise<StockMove[]> {
  const supabase = await staffClient();
  let query = supabase
    .from("stock_movements")
    .select("id, stock_item_id, change, reason, order_id, cost_paise, note, created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 500));
  if (stockItemId) {
    if (!/^[0-9a-f-]{36}$/.test(stockItemId)) return [];
    query = query.eq("stock_item_id", stockItemId);
  }
  const { data, error } = await query;
  if (error) fail("the stock log");
  return data.map((move) => ({ ...move, change: Number(move.change) }) as StockMove);
}

/** Every recipe, keyed by menu item, for the menu editor. */
export async function allRecipes(): Promise<Record<string, RecipeLine[]>> {
  const supabase = await staffClient();
  const { data, error } = await supabase.from("recipe_lines").select("menu_item_id, stock_item_id, quantity");
  if (error) fail("the recipes");
  const recipes: Record<string, RecipeLine[]> = {};
  for (const line of data) {
    const lines = recipes[line.menu_item_id] ?? [];
    lines.push({ stock_item_id: line.stock_item_id, quantity: Number(line.quantity) });
    recipes[line.menu_item_id] = lines;
  }
  return recipes;
}

/** Menu items for the staff order screen: available ones only, with their choices. */
export async function staffMenu() {
  const supabase = await staffClient();
  const [categories, items] = await Promise.all([
    supabase.from("categories").select("id, name, position").order("position").order("name"),
    supabase
      .from("menu_items")
      .select("id, category_id, name, price_paise, veg, available, position, choices")
      .eq("available", true)
      .order("position")
      .order("name")
  ]);
  if (categories.error || items.error) fail("the menu");
  return {
    categories: categories.data,
    items: items.data.map((item) => ({ ...item, choices: readChoices(item.choices) }))
  };
}

/** Places staff can take an order for: active tables, counters and rooms (with the room's open stay, if any). */
export async function orderPlaces() {
  const supabase = await staffClient();
  const [places, stays] = await Promise.all([
    supabase
      .from("dining_tables")
      .select("id, label, pickup, room")
      .eq("active", true)
      .order("position")
      .order("label"),
    supabase.from("stays").select("id, table_id, guest_name").is("closed_at", null)
  ]);
  if (places.error || stays.error) fail("the tables");
  return places.data.map((place) => ({
    ...place,
    stay: stays.data.find((stay) => stay.table_id === place.id) ?? null
  }));
}
