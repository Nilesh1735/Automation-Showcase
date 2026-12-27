"use server";

import { refresh } from "next/cache";
import { cycleNames, dateLabel } from "@/lib/billing";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { logProblem } from "@/lib/problem";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

/** A payment link for the client's next period, unless one is already waiting. */
export async function newPaymentLinkAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return failed();
  const supabase = await staffClient();
  const [{ data: client }, { data: waiting }] = await Promise.all([
    supabase.from("clients").select("cycle").eq("id", id).maybeSingle(),
    supabase.from("invoices").select("id").eq("client_id", id).in("status", ["open", "client_says_paid"]).limit(1)
  ]);
  if (!client) return failed("That client isn't here any more.");
  if (waiting?.length) return failed("A payment link is already waiting. Mark it paid or cancel it first.");
  const { error } = await supabase.rpc("create_invoice", { p_client: id });
  if (error) {
    if (error.message.includes("no price for this cycle")) {
      const cycle = cycleNames[client.cycle as keyof typeof cycleNames].toLowerCase();
      return failed(`Set the ${cycle} price in Settings first.`);
    }
    if (error.message.includes("client cancelled")) return failed("Reopen this client first.");
    logProblem("a payment link couldn't be made", { code: error.code });
    return failed();
  }
  refresh();
  return done("Payment link made. Send it on WhatsApp or copy it.");
}

/** Marks a payment received after checking it in the UPI app. Paying twice is harmless: the second does nothing. */
export async function markPaidAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "invoice", 36);
  if (!isUuid(id)) return failed();
  const supabase = await staffClient();
  const { data, error } = await supabase.rpc("mark_invoice_paid", { p_invoice: id });
  if (error) {
    if (error.message.includes("invoice cancelled")) return failed("This link was cancelled, so it can't be paid.");
    logProblem("a payment couldn't be marked paid", { code: error.code });
    return failed();
  }
  refresh();
  return done(`Marked paid. Paid until ${dateLabel(String(data))}.`);
}

export async function cancelLinkAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = field(form, "invoice", 36);
  if (!isUuid(id)) return failed();
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("invoices")
    .update({ status: "cancelled" })
    .eq("id", id)
    .in("status", ["open", "client_says_paid"])
    .select("client_id");
  if (error) return failed();
  const row = data?.[0];
  if (!row) return failed("This link is already paid or cancelled.");
  await supabase
    .from("events")
    .insert({ client_id: row.client_id, invoice_id: id, actor: staff.userId, kind: "link_cancelled" });
  refresh();
  return done("Link cancelled. It no longer takes payments.");
}
