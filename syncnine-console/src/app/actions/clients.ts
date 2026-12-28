"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { type Cycle, normalizePhone, whatsappLink, workspaceMessage } from "@/lib/billing";
import { sha256Hex } from "@/lib/crypto";
import { staffClient } from "@/lib/db/server";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { newLicenceKey } from "@/lib/licence";
import { logProblem } from "@/lib/problem";
import { requireStaff } from "@/lib/staff";
import { askSyncNine, checkInNow } from "@/lib/syncnine";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Details = {
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  cycle: Cycle;
  offer: boolean;
  free_until: string | null;
  paid_until?: string | null;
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
  if (email && !emailPattern.test(email)) return "Enter a valid email address, or leave it empty.";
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
    cycle,
    offer,
    free_until: freeUntil || null,
    ...(withPaidUntil ? { paid_until: paidUntil || null } : {}),
    notes: field(form, "notes", 2000)
  };
}

const offerFull = "Every place in the offer is taken. Untick the offer, or add places in Settings.";
const gone = "That client isn't here any more.";

/** What to tell someone whose change the database refused. */
function refused(what: string, error: { code: string; message: string }) {
  if (error.message === "no places left") return failed(offerFull);
  if (error.message === "client not found") return failed(gone);
  logProblem(what, { code: error.code });
  return failed();
}

export async function addClientAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const values = readDetails(form, false);
  if (typeof values === "string") return failed(values);
  const { data, error } = await staffClient().rpc("add_client", { values });
  if (error) return refused("a client couldn't be added", error);
  redirect(`/clients/${data}`);
}

export async function saveClientAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return failed();
  const values = readDetails(form, true);
  if (typeof values === "string") return failed(values);
  const { error } = await staffClient().rpc("save_client", { id, values });
  if (error) return refused("a client couldn't be saved", error);
  await checkInNow(id);
  refresh();
  return done("Saved.");
}

/** Pause or resume by hand. A paused SyncNine stops sending until it's resumed. */
export async function pauseClientAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  const pause = field(form, "pause", 5) === "true";
  if (!isUuid(id)) return failed();
  const { error } = await staffClient().rpc("pause_client", { id, pause });
  if (error) return refused("a client couldn't be paused or resumed", error);
  const told = await checkInNow(id);
  refresh();
  if (!pause) return done("Resumed.");
  return done(
    told ? "Paused. Their SyncNine has stopped sending." : "Paused. Their SyncNine stops sending within the hour."
  );
}

/** Cancelling ends the subscription and cancels any payment link still waiting; reopening brings it back. */
export async function cancelClientAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  const cancel = field(form, "cancel", 5) === "true";
  if (!isUuid(id)) return failed();
  const { error } = await staffClient().rpc("cancel_client", { id, cancel });
  if (error) return refused("a subscription couldn't be cancelled or reopened", error);
  await checkInNow(id);
  refresh();
  return done(cancel ? "Cancelled." : "Reopened.");
}

const syncnineAway = "SyncNine didn't answer. Please try again in a minute.";

/**
 * Makes the client's own SyncNine, with the person in their details as its owner, and answers the link where that
 * person chooses a password. Pressing it again after no answer came back carries on with the same one.
 */
export async function makeWorkspaceAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  const name = field(form, "person", 80);
  const email = field(form, "email", 254).toLowerCase();
  if (!isUuid(id)) return failed();
  if (!name) return failed("Enter the name of the person who will sign in first.");
  if (!emailPattern.test(email)) return failed("Enter the email they will sign in with.");
  const db = staffClient();
  const { data: client, error: readError } = await db
    .from("clients")
    .select("name, phone, workspace, cancelled_at")
    .eq("id", id)
    .maybeSingle();
  if (readError) return failed();
  if (!client) return failed(gone);
  if (client.cancelled_at) return failed("Reopen this client first.");
  if (client.workspace) return failed("They already have their SyncNine. Make a new sign-in link instead.");
  const licence = newLicenceKey();
  const made = await askSyncNine({ do: "make", client: id, business: client.name.slice(0, 80), name, email, licence });
  if (made.status === 409) return failed("That email already signs in to a SyncNine. Use another email.");
  if (!made.ok) return failed(syncnineAway);
  const { error } = await db.rpc("connect_workspace", {
    id,
    workspace: made.answer.workspace,
    licence_hash: await sha256Hex(licence)
  });
  if (error) {
    logProblem("a client's SyncNine was made but couldn't be saved here", { code: error.code });
    return failed("Their SyncNine is made, but it couldn't be saved here. Press the button once more.");
  }
  await checkInNow(id);
  refresh();
  return withLink("Their SyncNine is ready. Send them this link to choose a password. It works once, for two days.", {
    link: String(made.answer.link),
    name,
    phone: client.phone
  });
}

/** A new link for the owner of a client's SyncNine, when the first one ended or they forgot their password. */
export async function signInLinkAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = field(form, "client", 36);
  if (!isUuid(id)) return failed();
  const db = staffClient();
  const { data: client, error } = await db
    .from("clients")
    .select("name, contact_name, phone, workspace")
    .eq("id", id)
    .maybeSingle();
  if (error) return failed();
  if (!client?.workspace) return failed(gone);
  const made = await askSyncNine({ do: "link", workspace: client.workspace });
  if (made.status === 404) return failed("SyncNine has nobody to make a link for. Check their team there.");
  if (!made.ok) return failed(syncnineAway);
  await db.rpc("note_link", { id });
  refresh();
  return withLink("Send them this link to choose a new password. It works once, for two days.", {
    link: String(made.answer.link),
    name: client.contact_name || client.name,
    phone: client.phone
  });
}

const withLink = (words: string, { link, name, phone }: { link: string; name: string; phone: string }) => ({
  ...done(words),
  link,
  send: whatsappLink(phone, workspaceMessage(name, link))
});
