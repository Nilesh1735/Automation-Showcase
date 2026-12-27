"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getConnection } from "@/lib/connections";
import { dateKey, normalizePhone } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { captureLead } from "@/lib/lead-capture";
import { getLeadSettings } from "@/lib/lead-settings";
import {
  isDate,
  isOpenStage,
  leadStages,
  manualSources,
  newLinkCode,
  nextStage,
  safeStage,
  shiftDate
} from "@/lib/leads";
import { addLog } from "@/lib/logs";
import { getSettings } from "@/lib/settings";
import { requireStaff, staffWithRole } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

const adminsOnly = "Only owners and admins can change this.";
const notFound = "That lead wasn't found.";
const alreadyOpen = "This person already has another open lead. Close that one first.";

/** Someone who called, walked in or was referred. A person with an open lead gets that one updated. */
export async function addLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const name = field(form, "name", 120);
  const typed = field(form, "phone", 30);
  const phone = typed ? normalizePhone(typed) : "";
  if (phone === null) return failed("Type the number with its country code, like 919876543210.");
  if (!name && !phone) return failed("Enter a name or a number.");
  const how = manualSources.find((item) => item === field(form, "how", 20)) ?? "Other";
  const followUpOn = field(form, "follow_up_on", 10);
  if (followUpOn && !isDate(followUpOn)) return failed("Check the follow-up date.");
  const assignee = field(form, "assignee", 40);
  if (assignee && assignee !== "auto" && !isUuid(assignee)) return failed("Choose who follows up.");
  const saved = await captureLead({
    source: "manual",
    phone,
    name,
    detail: how,
    need: field(form, "need", 500),
    actor: staff.userId,
    followUpOn,
    ...(assignee === "auto" ? {} : { assignee })
  });
  if (!saved) return failed();
  const note = field(form, "note", 2000);
  if (note) {
    const supabase = await staffClient();
    await supabase.from("lead_events").insert({ lead_id: saved.id, kind: "note", body: note, actor: staff.userId });
  }
  redirect(`/leads/${saved.id}${saved.created ? "" : "?updated=1"}`);
}

/** Moves a card to the next stage. Does nothing when someone else moved it first. */
export async function moveLeadAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = form.get("lead");
  const from = safeStage(field(form, "from", 20));
  const to = from && nextStage(from);
  if (!isUuid(id) || !from || !to) return failed(notFound);
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("leads")
    .update({ stage: to })
    .eq("id", id)
    .eq("stage", from)
    .select("id");
  if (error) return failed();
  refresh();
  if (!data?.length) return failed("Someone else already moved this lead.");
  const { stageNames } = await getLeadSettings();
  return done(`Moved to ${stageNames[to]}.`);
}

/** The lead's own page: stage, who has it, the follow-up and the details. */
export async function saveLeadAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = form.get("lead");
  if (!isUuid(id)) return failed(notFound);
  const stage = safeStage(field(form, "stage", 20));
  if (!stage) return failed("Choose a stage.");
  const reason = field(form, "lost_reason", 300);
  if (stage === "lost" && !reason) return failed("Say why it was lost.");
  const assignee = field(form, "assignee", 40);
  if (assignee && !isUuid(assignee)) return failed("Choose who follows up.");
  const followUpOn = field(form, "follow_up_on", 10);
  if (followUpOn && !isDate(followUpOn)) return failed("Check the follow-up date.");
  const name = field(form, "name", 120);
  const typed = field(form, "phone", 30);
  const phone = typed ? normalizePhone(typed) : "";
  if (phone === null) return failed("Type the number with its country code, like 919876543210.");
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("leads")
    .update({
      stage,
      lost_reason: stage === "lost" ? reason : "",
      assignee: assignee || null,
      follow_up_on: isOpenStage(stage) && followUpOn ? followUpOn : null,
      follow_up_note: field(form, "follow_up_note", 300),
      name,
      phone,
      need: field(form, "need", 500)
    })
    .eq("id", id)
    .select("id");
  if (error?.code === "23505") return failed(alreadyOpen);
  if (error) return failed();
  if (!data?.length) return failed(notFound);
  refresh();
  return done("Saved.");
}

/** From the follow-up list: done, or moved to another day. */
export async function followUpAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const id = form.get("lead");
  if (!isUuid(id)) return failed(notFound);
  const move = field(form, "move", 10);
  const { time_zone } = await getSettings();
  const today = dateKey(new Date(), time_zone);
  const date = move === "tomorrow" ? shiftDate(today, 1) : move === "week" ? shiftDate(today, 7) : null;
  if (!date && move !== "done") return failed("Choose what to do.");
  const supabase = await staffClient();
  const { data, error } = await supabase.from("leads").update({ follow_up_on: date }).eq("id", id).select("id");
  if (error) return failed();
  if (!data?.length) return failed(notFound);
  refresh();
  return done(date ? "Moved." : "Done.");
}

export async function addLeadNoteAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = form.get("lead");
  if (!isUuid(id)) return failed(notFound);
  const body = field(form, "note", 2000);
  if (!body) return failed("Write a note.");
  const supabase = await staffClient();
  const { error } = await supabase.from("lead_events").insert({ lead_id: id, kind: "note", body, actor: staff.userId });
  if (error) return failed();
  refresh();
  return done("Added.");
}

/** Deletes a lead and its history for good. Their chat stays. */
export async function deleteLeadAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed("Only owners and admins can delete leads.");
  const id = form.get("lead");
  if (!isUuid(id)) return failed(notFound);
  const supabase = await staffClient();
  const { data, error } = await supabase.from("leads").delete().eq("id", id).select("id");
  if (error || !data?.length) return failed();
  await addLog("leads", "A lead was deleted.");
  redirect("/leads");
}

/* Lead settings ---------------------------------------------------------------------------------------------------- */

export async function saveLeadSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const names = Object.fromEntries(leadStages.map((stage) => [stage, field(form, `stage_${stage}`, 24)]));
  if (Object.values(names).some((name) => !name)) return failed("Give every stage a name.");
  const used = new Set(Object.values(names).map((name) => name.toLowerCase()));
  if (used.size < leadStages.length) return failed("Give each stage its own name.");
  const assign = field(form, "assign", 10);
  if (assign !== "nobody" && assign !== "person" && assign !== "turns") return failed("Choose who gets new leads.");
  const assignee = field(form, "assignee", 40);
  if (assign === "person" && !isUuid(assignee)) return failed("Choose the person who gets new leads.");
  const turns = form.getAll("turns").filter(isUuid).slice(0, 100);
  const typedDays = field(form, "follow_up_days", 3);
  const days = typedDays === "" ? null : Number(typedDays);
  if (days !== null && (!Number.isInteger(days) || days < 0 || days > 60)) return failed("Choose 0 to 60 days.");
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("settings")
    .update({
      lead_stage_names: names,
      lead_assign: assign,
      lead_assignee: assign === "person" ? assignee : null,
      lead_turns: assign === "turns" ? turns : [],
      lead_follow_up_days: days
    })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) return failed();
  await addLog("leads", "Lead settings were changed.");
  refresh();
  return done("Saved.");
}

/** Makes a lead link with its own code. */
export async function addLeadLinkAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await staffWithRole("admin");
  if (!staff) return failed(adminsOnly);
  const name = field(form, "name", 60);
  const message = field(form, "message", 300).replace(/\s+/g, " ");
  if (!name) return failed("Name the link, like Instagram bio.");
  if (!message) return failed("Write the message customers send.");
  const whatsapp = await getConnection("whatsapp");
  if (!whatsapp.details.displayPhone) return failed("Connect WhatsApp first: the link opens a chat with your number.");
  const supabase = await staffClient();
  // Two links getting the same code is about one in 28 million; try again if it happens.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { error } = await supabase
      .from("lead_links")
      .insert({ name, message, code: newLinkCode(), created_by: staff.userId });
    if (!error) {
      await addLog("leads", `Lead link ${name} was made.`);
      refresh();
      return done("Made. Copy the link or download its QR code above.");
    }
    if (error.code !== "23505") break;
  }
  return failed();
}

/** A link that is off still opens WhatsApp, but messages from it no longer add leads. */
export async function toggleLeadLinkAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("link");
  if (!isUuid(id)) return failed("That link wasn't found.");
  const active = form.get("active") === "true";
  const supabase = await staffClient();
  const { error } = await supabase.from("lead_links").update({ active }).eq("id", id);
  if (error) return failed();
  refresh();
  return done(active ? "Turned on." : "Turned off.");
}

export async function deleteLeadLinkAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("link");
  if (!isUuid(id)) return failed("That link wasn't found.");
  const supabase = await staffClient();
  const { data, error } = await supabase.from("lead_links").delete().eq("id", id).select("name");
  if (error) return failed();
  if (data?.[0]) await addLog("leads", `Lead link ${data[0].name} was deleted.`);
  refresh();
  return done("Deleted.");
}
