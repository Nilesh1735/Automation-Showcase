import "server-only";
import { cache } from "react";
import {
  orderColumns,
  settingsColumns,
  settingsColumnsBeforeArea,
  settingsColumnsBeforeRoomPause,
  settingsColumnsBeforeVenue
} from "@/lib/columns";
import { type ChoiceGroup, type OrderStatus, readChoices } from "@/lib/core";
import { safeEqual } from "@/lib/crypto";
import { isDemo } from "@/lib/env";
import type { PaidVia, PaymentMethod, PaymentStatus } from "@/lib/payments";
import { serviceClient } from "@/lib/supabase/server";
import { parseVenueAreas, type VenueArea } from "@/lib/venue";

export { orderColumns, settingsColumns };

export type Settings = {
  restaurant_name: string;
  tagline: string;
  address: string;
  brand_color: string;
  /** Tables and counters. */
  accepting_orders: boolean;
  /** Hotel rooms, paused apart from the restaurant. */
  accepting_room_orders: boolean;
  pay_at_counter: boolean;
  pay_online: boolean;
  tax_percent: number;
  tax_label: string;
  welcome_offer_enabled: boolean;
  welcome_offer: string;
  welcome_discount_percent: number;
  logo_url: string | null;
  pay_upi: boolean;
  upi_id: string | null;
  upi_name: string;
  gstin: string | null;
  pay_at_checkout: boolean;
  invoice_prefix: string;
  /** Where guests rate the venue (a Google review link), shown once an order is complete. Empty hides it. */
  review_url: string;
  /** The room price per night the check-in form starts from. */
  room_rate_paise: number;
  room_tax_percent: number;
  /** The venue's location for the pay-at-counter check, or null for no check. */
  venue_lat: number | null;
  venue_lng: number | null;
  venue_radius_m: number;
  /** Drawn areas around the venue that replace the point and distance, or null. */
  venue_areas: VenueArea[] | null;
};

export type Category = { id: string; name: string; position: number };
export type MenuItem = {
  id: string;
  category_id: string;
  name: string;
  description: string;
  price_paise: number;
  veg: boolean;
  available: boolean;
  position: number;
  image_url: string | null;
  choices: ChoiceGroup[];
};
export type DiningTable = {
  id: string;
  label: string;
  code: string;
  active: boolean;
  position: number;
  pickup: boolean;
  /** A hotel room: guests pay now or add the order to their stay. */
  room: boolean;
};
export type OrderItem = {
  id: string;
  name: string;
  veg: boolean;
  unit_price_paise: number;
  quantity: number;
  choices: string;
};
export type Order = {
  id: string;
  number: number;
  table_label: string;
  pickup: boolean;
  room: boolean;
  /** "staff" for orders staff took themselves. */
  source: "guest" | "staff";
  /** Set when the guest checked their WhatsApp number. */
  guest_id: string | null;
  guest_name: string;
  note: string;
  offer_text: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
  /** The tax rate when it was ordered (older orders have none). */
  tax_percent: number | null;
  /** How it was actually paid, once paid. */
  paid_via: PaidVia | null;
  /** The bill it was settled on, once paid. */
  invoice_id: string | null;
  created_at: string;
  order_items: OrderItem[];
};

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`Couldn't load ${what}: ${error?.message ?? "no data"}`);
}

export const getSettings = cache(async (): Promise<Settings> => {
  return readSettings(serviceClient());
});

type SettingsReader = { from: ReturnType<typeof serviceClient>["from"] };

/**
 * The settings row. On a database without the newer columns yet (42703), it reads what is there: rooms follow the
 * restaurant's switch and there is no venue location, so the site keeps working while a migration waits.
 */
export async function readSettings(client: SettingsReader): Promise<Settings> {
  type Newer = "accepting_room_orders" | "venue_lat" | "venue_lng" | "venue_radius_m" | "venue_areas";
  type Row = Omit<Settings, Newer> & Partial<Omit<Pick<Settings, Newer>, "venue_areas">> & { venue_areas?: unknown };
  let row: Row | null = null;
  let lastError: { code?: string; message: string } | null = null;
  for (const columns of [
    settingsColumns,
    settingsColumnsBeforeArea,
    settingsColumnsBeforeVenue,
    settingsColumnsBeforeRoomPause
  ]) {
    const read = await client.from("settings").select(columns).single();
    if (!read.error && read.data) {
      row = read.data as unknown as Row;
      break;
    }
    lastError = read.error;
    if (read.error?.code !== "42703") break;
  }
  if (!row) fail("the restaurant settings", lastError);
  return {
    ...row,
    accepting_room_orders: row.accepting_room_orders ?? row.accepting_orders,
    tax_percent: Number(row.tax_percent),
    room_tax_percent: Number(row.room_tax_percent),
    venue_lat: row.venue_lat ?? null,
    venue_lng: row.venue_lng ?? null,
    venue_radius_m: row.venue_radius_m ?? 50,
    venue_areas: parseVenueAreas(row.venue_areas)
  };
}

/** The demo seed's fixed table and room codes (de30…0001 and so on), which only the showcase may use. */
const demoTableCode = /^de30{18}\d{3}$/;

/**
 * The table a QR code points to, or null for an unknown or switched-off code. Looked up once per request. Real codes
 * are 24 random hex characters, so changing a digit in the link finds nothing. The demo's fixed codes work only on the
 * showcase, in case its seed data ever reaches a client's database.
 */
export const getTableByCode = cache(async (code: string): Promise<DiningTable | null> => {
  if (!/^[0-9a-f]{24}$/.test(code)) return null;
  if (demoTableCode.test(code) && !isDemo()) return null;
  const { data } = await serviceClient()
    .from("dining_tables")
    .select("id, label, code, active, position, pickup, room")
    .eq("code", code)
    .maybeSingle();
  return data?.active ? data : null;
});

export const getMenu = cache(async (): Promise<{ categories: Category[]; items: MenuItem[] }> => {
  const client = serviceClient();
  const [categories, items] = await Promise.all([
    client.from("categories").select("id, name, position").order("position").order("name"),
    client
      .from("menu_items")
      .select("id, category_id, name, description, price_paise, veg, available, position, image_url, choices")
      .order("position")
      .order("name")
  ]);
  if (categories.error) fail("the menu", categories.error);
  if (items.error) fail("the menu", items.error);
  return {
    categories: categories.data,
    items: items.data.map((item) => ({ ...item, choices: readChoices(item.choices) }))
  };
});

/** Whether a token is the one in this order's status link. Looked up by order id, then compared in constant time. */
export async function checkOrderToken(id: string, token: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{32}$/.test(token)) return false;
  const { data } = await serviceClient().from("order_access").select("token").eq("order_id", id).maybeSingle();
  return typeof data?.token === "string" && safeEqual(data.token, token);
}

/** The stars a guest already gave this order, or null. Call only after the order's token was checked. */
export async function getOrderRating(orderId: string): Promise<number | null> {
  const { data } = await serviceClient().from("order_feedback").select("rating").eq("order_id", orderId).maybeSingle();
  return typeof data?.rating === "number" ? data.rating : null;
}

const tokenShape = /^[0-9a-f]{32}$/;
const idShape = /^[0-9a-f-]{36}$/;

/** The token of an order row fetched with `order_access(token)` embedded; the embed is one row or a one-item list. */
function embeddedToken(row: { order_access?: unknown }): string | null {
  const access = Array.isArray(row.order_access) ? row.order_access[0] : row.order_access;
  const token = (access as { token?: unknown } | null | undefined)?.token;
  return typeof token === "string" ? token : null;
}

/**
 * Reads an order and its access token in one query, then compares the token in constant time. The row is only
 * returned when the token matches, and the token never leaves this function.
 */
async function orderWithToken<T extends object>(id: string, token: string, columns: string): Promise<T | null> {
  if (!idShape.test(id) || !tokenShape.test(token)) return null;
  const { data } = await serviceClient()
    .from("orders")
    .select(`${columns}, order_access(token)`)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as { order_access?: unknown };
  const stored = embeddedToken(row);
  if (stored === null || !safeEqual(stored, token)) return null;
  const { order_access: _token, ...rest } = row;
  return rest as T;
}

/** A diner's order, only with the token from their own status link. */
export async function getOrderForDiner(id: string, token: string): Promise<Order | null> {
  return orderWithToken<Order>(id, token, orderColumns);
}

/** The bill an order was settled on: its number, whether it covers other orders too, and whether it was voided. */
export async function getBillForOrder(invoiceId: string) {
  if (!idShape.test(invoiceId)) return null;
  const { data } = await serviceClient()
    .from("invoices")
    .select("number, kind, voided_at")
    .eq("id", invoiceId)
    .maybeSingle();
  return data as { number: string; kind: "order" | "table" | "stay"; voided_at: string | null } | null;
}

/** Just the status fields the status page polls for: no items, so a lighter query than the whole order. */
export async function getOrderStatusForDiner(
  id: string,
  token: string
): Promise<Pick<Order, "status" | "payment_status" | "payment_method" | "paid_via" | "room" | "pickup"> | null> {
  return orderWithToken(id, token, "status, payment_status, payment_method, paid_via, room, pickup");
}
