"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { type Cycle, normalizePhone, normalizeSiteUrl } from "@/lib/billing";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { newLicenceKey, sha256Hex } from "@/lib/licence";
import { logProblem } from "@/lib/problem";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

type Details = {
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  site_url: string;
  cycle: Cycle;
  offer: boolean;
  free_until: string | null;
  paid_until: string | null;
  notes: string;
};

/** A client's details from the form, or the first problem with them. */
function readDetails(form: FormData, withPaidUntil: boolean): Details | string {
  const name = field(form, "name", 120);
  if (!name) return "Enter the business name.";
  const phoneText = field(form, "phone", 30);
  const phone = phoneText ? normalizePhone(phoneText) : "";
  if (phone === null) return "Enter the WhatsApp number with its country code, like 91 98765 43210.";
  const email = field(form, "email", 254).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email address, or leave it empty.";
  const site = normalizeSiteUrl(field(form, "site_url", 200));
  if (site === null) return "Enter the copy's address as https://name.example.com, or leave it empty.";
  const cycle = field(form, "cycle", 10);
  if (cycle !== "monthly" && cycle !== "yearly") return "Choose monthly or yearly.";
  const offer = field(form, "offer", 5) === "on";
  if (offer && cycle === "yearly") return "The offer is for monthly billing. Choose monthly, or untick the offer.";
  const freeUntil = field(form, "free_until", 10);
  if (freeUntil && !datePattern.test(freeUntil)) return "Check the free period's end date.";
  const paidUntil = withPaidUntil ? field(form, "paid_until", 10) : "";
  if (paidUntil && !datePattern.test(paidUntil)) return "Check the paid until date.";
  return {
    name,
    contact_name: field(form, "contact_name", 120),
    phone,
    email,
    site_url: site,
    cycle,
    offer,
    free_until: freeUntil || null,
    paid_until: paidUntil || null,
    notes: field(form, "notes", 2000)
  };
}

const offerFull = "Every place in the offer is taken. Untick the offer, or add places in Settings.";

export async function addClientAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const details = readDetails(form, false);
  if (typeof details === "string") return failed(details);
  const supabase = await staffClient();
  const { paid_until: _unused, ...values } = details;
  const { data, error } = await supabase.from("clients").insert(values).select("id").single();
  if (error?.message.includes("no places left")) return failed(offerFull);
  if (error || !data) {
    logProblem("a client couldn't be added", { code: error?.code ?? "no row" });
    return failed();
  }
  await supabase.from("events").insert({
    client_id: data.id,
    actor: staff.userId,
    kind: "client_added",
    detail: details.offer ? "On the offer" : ""
  });
  redirect(`/clients/${data.id}`);
}

export async function saveClientAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return failed();
  const details = readDetails(form, true);
  if (typeof details === "string") return failed(details);
  const supabase = await staffClient();
  const { data: before } = await supabase.from("clients").select("free_until, paid_until").eq("id", id).maybeSingle();
  if (!before) return failed("That client isn't here any more.");
  const { error } = await supabase.from("clients").update(details).eq("id", id);
  if (error?.message.includes("no places left")) return failed(offerFull);
  if (error) {
    logProblem("a client couldn't be saved", { code: error.code });
    return failed();
  }
  const datesChanged = before.free_until !== details.free_until || before.paid_until !== details.paid_until;
  await supabase.from("events").insert({
    client_id: id,
    actor: staff.userId,
    kind: datesChanged ? "dates_changed" : "details_changed",
    detail: datesChanged
      ? `Free until ${details.free_until ?? "none"}, paid until ${details.paid_until ?? "none"}`.slice(0, 300)
      : ""
  });
  refresh();
  return done("Saved.");
}

/** Pause or resume by hand. A paused copy stops sending until it's resumed. */
export async function pauseClientAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = field(form, "client", 36);
  const pause = field(form, "pause", 5) === "true";
  if (!isUuid(id)) return failed();
  const supabase = await staffClient();
  const { data, error } = await supabase.from("clients").update({ paused: pause }).eq("id", id).select("id");
  if (error || !data?.length) return failed();
  await supabase.from("events").insert({ client_id: id, actor: staff.userId, kind: pause ? "paused" : "resumed" });
  refresh();
  return done(pause ? "Paused. Their copy stops sending within the hour." : "Resumed.");
}

/** Cancelling ends the subscription and cancels any payment link still waiting; reopening undoes it. */
export async function cancelClientAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = field(form, "client", 36);
  const cancel = field(form, "cancel", 5) === "true";
  if (!isUuid(id)) return failed();
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("clients")
    .update({ cancelled_at: cancel ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) return failed();
  if (cancel) {
    await supabase
      .from("invoices")
      .update({ status: "cancelled" })
      .eq("client_id", id)
      .in("status", ["open", "client_says_paid"]);
  }
  await supabase.from("events").insert({ client_id: id, actor: staff.userId, kind: cancel ? "cancelled" : "reopened" });
  refresh();
  return done(cancel ? "Cancelled." : "Reopened.");
}

export type KeyState = { error: string; key?: string };

/** Makes a new licence key and keeps only its hash. The old key stops working straight away. */
export async function makeLicenceKeyAction(_state: KeyState, form: FormData): Promise<KeyState> {
  const staff = await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return { error: "That didn't work. Please try again." };
  const key = newLicenceKey();
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("clients")
    .update({ licence_hash: await sha256Hex(key), licence_checked_at: null })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) {
    logProblem("a licence key couldn't be saved", { code: error?.code ?? "no row" });
    return { error: "That didn't work. Please try again." };
  }
  await supabase.from("events").insert({ client_id: id, actor: staff.userId, kind: "key_made" });
  return { error: "", key };
}
