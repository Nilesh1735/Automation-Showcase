import "server-only";
import { cache } from "react";
import { mustAnswer } from "@/lib/answers";
import { type Cycle, type InvoiceStatus, offerPrice, type SubscriptionStatus } from "@/lib/billing";
import { staffClient } from "@/lib/db/server";

/** Business dates and times are shown in India's time. */
export const timeZone = "Asia/Kolkata";

export type Settings = {
  seller_name: string;
  plan_name: string;
  monthly_price_paise: number | null;
  yearly_price_paise: number | null;
  upi_id: string;
  payee_name: string;
  grace_days: number;
  reminder_days: number;
  gstin: string;
  offer_percent: number;
  offer_places: number;
};

export type ClientRow = {
  id: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  cycle: Cycle;
  free_until: string | null;
  paid_until: string | null;
  paused: boolean;
  cancelled_at: string | null;
  licence_checked_at: string | null;
  notes: string;
  created_at: string;
  /** Their own SyncNine, once it's made. */
  workspace: string | null;
  covered_until: string | null;
  status: SubscriptionStatus;
  last_paid_at: string | null;
  /** On the launch offer, until the subscription is cancelled. */
  offer: boolean;
};

export type InvoiceRow = {
  id: string;
  client_id: string;
  number: number;
  cycle: Cycle;
  period_start: string;
  period_end: string;
  amount_paise: number;
  list_price_paise: number;
  discount_percent: number;
  status: InvoiceStatus;
  utr: string;
  claimed_at: string | null;
  paid_at: string | null;
  access_key: string;
  created_at: string;
};

export const settingsColumns =
  "seller_name, plan_name, monthly_price_paise, yearly_price_paise, upi_id, payee_name, grace_days, reminder_days, gstin, offer_percent, offer_places";
export const invoiceColumns =
  "id, client_id, number, cycle, period_start, period_end, amount_paise, list_price_paise, discount_percent, status, utr, claimed_at, paid_at, access_key, created_at";

/** The plan, prices and UPI details, read as the signed-in staff member. */
export const getSettings = cache(async (): Promise<Settings> => {
  const { data, error } = await staffClient().from("settings").select(settingsColumns).maybeSingle();
  if (error || !data) throw new Error(`SyncNine Console: settings couldn't be read (${error?.message ?? "no row"}).`);
  return data as Settings;
});

/** How many clients hold a place in the offer. Cancelled clients never do. */
export const offerPlacesUsed = cache(async (): Promise<number> => {
  const { count, error } = await staffClient()
    .from("clients")
    .select("id", { count: "exact", head: true })
    .eq("offer", true);
  if (error) throw new Error(`SyncNine Console: the offer's places couldn't be counted (${error.message}).`);
  return count ?? 0;
});

/** Clients with their status and last payment, by name: those with some statuses, or some words in their name. */
export async function clientList(which: { statuses?: SubscriptionStatus[]; search?: string; limit?: number } = {}) {
  const { data, error } = await staffClient().rpc("client_overview", which);
  mustAnswer({ error });
  return data as ClientRow[];
}

export async function clientById(id: string) {
  const { data, error } = await staffClient().rpc("client_overview", { id });
  mustAnswer({ error });
  return (data as ClientRow[])[0] ?? null;
}

type Billed = Pick<ClientRow, "cycle" | "offer">;

export const listPriceFor = (settings: Settings, cycle: Cycle) =>
  cycle === "yearly" ? settings.yearly_price_paise : settings.monthly_price_paise;

/** What the client's next link charges: today's price, less the offer when they have it. */
export function priceFor(settings: Settings, client: Billed) {
  const price = listPriceFor(settings, client.cycle);
  return price !== null && client.offer ? offerPrice(price, settings.offer_percent) : price;
}

/** What a client brings in per month at today's prices (a yearly price over 12), or null with no price set. */
export function monthlyValue(settings: Settings, client: Billed) {
  const price = priceFor(settings, client);
  if (price === null) return null;
  return client.cycle === "yearly" ? Math.round(price / 12) : price;
}
