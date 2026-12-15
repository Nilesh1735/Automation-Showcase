import "server-only";
import { type ChoiceGroup, type OrderStatus, readChoices } from "@/lib/core";
import { orderColumns, settingsColumns } from "@/lib/columns";
import { safeEqual } from "@/lib/crypto";
import { serviceClient } from "@/lib/supabase/server";

export { orderColumns, settingsColumns };

export type Settings = {
  restaurant_name: string;
  tagline: string;
  address: string;
  brand_color: string;
  accepting_orders: boolean;
  pay_at_counter: boolean;
  pay_online: boolean;
  tax_percent: number;
  tax_label: string;
  welcome_offer_enabled: boolean;
  welcome_offer: string;
  welcome_discount_percent: number;
  logo_url: string | null;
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
  guest_name: string;
  note: string;
  offer_text: string;
  status: OrderStatus;
  payment_method: "counter" | "online";
  payment_status: "unpaid" | "pending" | "paid" | "failed" | "refunded";
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
  created_at: string;
  order_items: OrderItem[];
};

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`Couldn't load ${what}: ${error?.message ?? "no data"}`);
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await serviceClient().from("settings").select(settingsColumns).single();
  if (error || !data) fail("the restaurant settings", error);
  return { ...data, tax_percent: Number(data.tax_percent) };
}

/** The table a QR code points to, or null for an unknown or switched-off code. */
export async function getTableByCode(code: string): Promise<DiningTable | null> {
  if (!/^[0-9a-f]{24}$/.test(code)) return null;
  const { data } = await serviceClient()
    .from("dining_tables")
    .select("id, label, code, active, position, pickup")
    .eq("code", code)
    .maybeSingle();
  return data?.active ? data : null;
}

export async function getMenu(): Promise<{ categories: Category[]; items: MenuItem[] }> {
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
}

/** Whether a token is the one in this order's status link. Looked up by order id, then compared in constant time. */
export async function checkOrderToken(id: string, token: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{32}$/.test(token)) return false;
  const { data } = await serviceClient().from("order_access").select("token").eq("order_id", id).maybeSingle();
  return typeof data?.token === "string" && safeEqual(data.token, token);
}

/** A diner's order, only with the token from their own status link. */
export async function getOrderForDiner(id: string, token: string): Promise<Order | null> {
  if (!(await checkOrderToken(id, token))) return null;
  const { data } = await serviceClient().from("orders").select(orderColumns).eq("id", id).maybeSingle();
  return (data as Order | null) ?? null;
}
