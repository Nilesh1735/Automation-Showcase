"use server";

import { refresh } from "next/cache";
import { isGstin, isUpiId, parseRupees } from "@/lib/billing";
import { done, type FormState, failed, field } from "@/lib/forms";
import { logProblem } from "@/lib/problem";
import { staffWithRole } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

/** A price field: empty means no price yet (no links for that cycle), otherwise rupees of at least ₹1. */
function price(form: FormData, name: string, max: number) {
  const text = field(form, name, 20);
  if (!text) return null;
  const paise = parseRupees(text);
  return paise !== null && paise >= 100 && paise <= max ? paise : undefined;
}

function wholeNumber(form: FormData, name: string, min: number, max: number) {
  const text = field(form, name, 4);
  if (!/^\d{1,4}$/.test(text)) return undefined;
  const value = Number(text);
  return value >= min && value <= max ? value : undefined;
}

export async function saveSettingsAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await staffWithRole("owner");
  if (!staff) return failed("Only the owner can change the plan, prices and UPI details.");
  const planName = field(form, "plan_name", 40);
  if (!planName) return failed("Enter the plan's name.");
  const sellerName = field(form, "seller_name", 80);
  if (!sellerName) return failed("Enter the seller name.");
  const monthly = price(form, "monthly_price", 100000000);
  if (monthly === undefined) return failed("Enter the monthly price in rupees, like 999, or leave it empty.");
  const yearly = price(form, "yearly_price", 1000000000);
  if (yearly === undefined) return failed("Enter the yearly price in rupees, like 9999, or leave it empty.");
  const upiId = field(form, "upi_id", 130);
  if (!isUpiId(upiId)) return failed("Enter a UPI ID, like name@okaxis.");
  const graceDays = wholeNumber(form, "grace_days", 0, 60);
  if (graceDays === undefined) return failed("Grace days must be a whole number from 0 to 60.");
  const reminderDays = wholeNumber(form, "reminder_days", 1, 30);
  if (reminderDays === undefined) return failed("Reminder days must be a whole number from 1 to 30.");
  const offerPercent = wholeNumber(form, "offer_percent", 1, 90);
  if (offerPercent === undefined) return failed("The offer must be a whole number from 1 to 90 percent.");
  const offerPlaces = wholeNumber(form, "offer_places", 0, 1000);
  if (offerPlaces === undefined) return failed("The number of clients on the offer must be from 0 to 1000.");
  const gstin = field(form, "gstin", 15).toUpperCase();
  if (gstin && !isGstin(gstin)) return failed("Check the GSTIN: it has 15 characters, like 22AAAAA0000A1Z5.");
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("settings")
    .update({
      plan_name: planName,
      seller_name: sellerName,
      monthly_price_paise: monthly,
      yearly_price_paise: yearly,
      upi_id: upiId,
      payee_name: field(form, "payee_name", 80),
      grace_days: graceDays,
      reminder_days: reminderDays,
      offer_percent: offerPercent,
      offer_places: offerPlaces,
      gstin
    })
    .eq("id", true)
    .select("plan_name");
  if (error || !data?.length) {
    logProblem("settings couldn't be saved", { code: error?.code ?? "no row" });
    return failed();
  }
  refresh();
  return done("Saved. New payment links use these details. Links already sent keep their amount.");
}
