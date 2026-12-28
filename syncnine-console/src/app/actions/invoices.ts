"use server";

import { refresh } from "next/cache";
import { cycleNames, dateLabel } from "@/lib/billing";
import { staffClient } from "@/lib/db/server";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { logProblem } from "@/lib/problem";
import { requireStaff } from "@/lib/staff";
import { checkInNow } from "@/lib/syncnine";

/** Why the database didn't make a payment link, in words for the person who asked. */
const whyNot: Record<string, string> = {
  "client not found": "That client isn't here any more.",
  "client cancelled": "Reopen this client first.",
  "a link is waiting": "A payment link is already waiting. Mark it paid or cancel it first.",
  "no UPI ID": "Add the UPI ID payments go to in Settings first."
};

/** A payment link for the client's next period, unless one is already waiting. */
export async function newPaymentLinkAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return failed();
  const db = staffClient();
  const { error } = await db.rpc("create_invoice", { client: id });
  if (error?.message === "no price for this cycle") {
    const { data: client } = await db.from("clients").select("cycle").eq("id", id).maybeSingle();
    const cycle = cycleNames[client?.cycle as keyof typeof cycleNames]?.toLowerCase() ?? "";
    return failed(`Set the ${cycle} price in Settings first.`);
  }
  if (error) {
    const known = whyNot[error.message];
    if (known) return failed(known);
    logProblem("a payment link couldn't be made", { code: error.code });
    return failed();
  }
  await checkInNow(id);
  refresh();
  return done("Payment link made. Send it on WhatsApp or copy it.");
}

/** Marks a payment received after checking it in the UPI app. Pressing twice is harmless: the second does nothing. */
export async function markPaidAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "invoice", 36);
  if (!isUuid(id)) return failed();
  const db = staffClient();
  const { data, error } = await db.rpc("mark_invoice_paid", { invoice: id });
  if (error) {
    if (error.message === "invoice cancelled") return failed("This link was cancelled, so it can't be paid.");
    logProblem("a payment couldn't be marked paid", { code: error.code });
    return failed();
  }
  await checkInAfter(id);
  refresh();
  return done(`Marked paid. Paid until ${dateLabel(String(data))}.`);
}

export async function cancelLinkAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "invoice", 36);
  if (!isUuid(id)) return failed();
  const { data, error } = await staffClient().rpc("cancel_invoice", { invoice: id });
  if (error) return failed();
  if (!data) return failed("This link is already paid or cancelled.");
  await checkInAfter(id);
  refresh();
  return done("Link cancelled. It no longer takes payments.");
}

/** Tells the client's SyncNine, so a payment opens it again at once and a cancelled link leaves its reminder. */
async function checkInAfter(invoice: string) {
  const { data } = await staffClient().from("invoices").select("client_id").eq("id", invoice).maybeSingle();
  if (data) await checkInNow(data.client_id);
}
