import "server-only";
import { cache } from "react";
import type { Cycle, InvoiceStatus, SubscriptionStatus } from "@/lib/billing";
import { staffClient } from "@/lib/supabase/server";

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
};

export type ClientRow = {
  id: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  site_url: string;
  cycle: Cycle;
  free_until: string | null;
  paid_until: string | null;
  paused: boolean;
  cancelled_at: string | null;
  licence_checked_at: string | null;
  notes: string;
  created_at: string;
  has_licence: boolean;
  covered_until: string | null;
  status: SubscriptionStatus;
  last_paid_at: string | null;
};

export type InvoiceRow = {
  id: string;
  client_id: string;
  number: number;
  cycle: Cycle;
  period_start: string;
  period_end: string;
  amount_paise: number;
  status: InvoiceStatus;
  utr: string;
  claimed_at: string | null;
  paid_at: string | null;
  access_key: string;
  created_at: string;
};

export const settingsColumns =
  "seller_name, plan_name, monthly_price_paise, yearly_price_paise, upi_id, payee_name, grace_days, reminder_days, gstin";
export const clientColumns =
  "id, name, contact_name, phone, email, site_url, cycle, free_until, paid_until, paused, cancelled_at, licence_checked_at, notes, created_at, has_licence, covered_until, status, last_paid_at";
export const invoiceColumns =
  "id, client_id, number, cycle, period_start, period_end, amount_paise, status, utr, claimed_at, paid_at, access_key, created_at";

/** The plan, prices and UPI details, read as the signed-in staff member. */
export const getSettings = cache(async (): Promise<Settings> => {
  const supabase = await staffClient();
  const { data, error } = await supabase.from("settings").select(settingsColumns).maybeSingle();
  if (error || !data) throw new Error(`SyncNine Console: settings couldn't be read (${error?.message ?? "no row"}).`);
  return data as Settings;
});

export const priceFor = (settings: Settings, cycle: Cycle) =>
  cycle === "yearly" ? settings.yearly_price_paise : settings.monthly_price_paise;

/** What a client brings in per month at today's prices (a yearly price over 12), or null with no price set. */
export function monthlyValue(settings: Settings, cycle: Cycle) {
  const price = priceFor(settings, cycle);
  if (price === null) return null;
  return cycle === "yearly" ? Math.round(price / 12) : price;
}
