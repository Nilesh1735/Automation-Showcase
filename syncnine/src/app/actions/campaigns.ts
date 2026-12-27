"use server";

import { refresh } from "next/cache";
import { noHold } from "@/lib/campaign-hold";
import { normalizePhone, zonedTimeToUtc } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid, stillUploading, uploadedFiles } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { getSettings } from "@/lib/settings";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";
import { type TemplateComponent, templateShape } from "@/lib/templates";

const adminsOnly = "Only owners and admins can run campaigns.";
const maxRecipients = 10_000;

type Recipient = { phone: string; name: string; values: Record<string, string> };

function readRecipients(raw: string): Recipient[] | null {
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  for (const item of list.slice(0, maxRecipients)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const phone = normalizePhone(String(entry.phone ?? ""));
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const values: Record<string, string> = {};
    if (entry.values && typeof entry.values === "object") {
      for (const [key, value] of Object.entries(entry.values as Record<string, unknown>).slice(0, 30)) {
        values[key.slice(0, 60)] = String(value ?? "").slice(0, 500);
      }
    }
    recipients.push({ phone, name: String(entry.name ?? "").slice(0, 120), values });
  }
  return recipients;
}

/** Saves a campaign and its people. The scheduler sends it in batches from the chosen time. */
export async function createCampaignAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await staffWithRole("admin");
  if (!staff) return failed(adminsOnly);
  if (stillUploading(form)) return failed("Wait for the header file to finish uploading.");
  const name = field(form, "name", 80);
  if (!name) return failed("Name the campaign.");
  const templateId = form.get("template");
  if (!isUuid(templateId)) return failed("Choose a template.");
  const db = serviceClient();
  const { data: template } = await db
    .from("templates")
    .select("id, name, status, category, components")
    .eq("id", templateId)
    .maybeSingle();
  if (template?.status !== "APPROVED") return failed("Choose an approved template.");
  const shape = templateShape((template.components ?? []) as TemplateComponent[]);
  if (!shape.sendable || template.category === "AUTHENTICATION")
    return failed("That template can't be sent from SyncNine.");
  const rawRecipients = form.get("recipients");
  if (typeof rawRecipients !== "string" || rawRecipients.length > 3_500_000)
    return failed("The list is too big. Send up to 10,000 people at a time.");
  const recipients = readRecipients(rawRecipients);
  if (!recipients || recipients.length === 0) return failed("Add at least one number.");
  const variables: Record<string, { column?: string; text?: string }> = {};
  for (let index = 1; index <= shape.bodyVariables; index += 1) {
    const source = field(form, `source_${index}`, 80);
    const text = field(form, `text_${index}`, 500);
    if (source === "__text") {
      if (!text) return failed(`Type the words for {{${index}}}.`);
      variables[String(index)] = { text };
    } else if (source) variables[String(index)] = text ? { column: source, text } : { column: source };
    else return failed(`Choose where {{${index}}} comes from.`);
  }
  let headerPath = "";
  if (shape.needsMedia) {
    const [file] = uploadedFiles(form, "header", 1);
    if (!file) return failed("Choose the header file.");
    headerPath = file.path;
  }
  const settings = await getSettings();
  let sendAt = new Date();
  if (form.get("when") === "later") {
    const at = zonedTimeToUtc(field(form, "send_at", 20), settings.time_zone);
    if (!at || at.getTime() < Date.now() + 60_000) return failed("Choose a time at least a minute from now.");
    if (at.getTime() > Date.now() + 90 * 24 * 60 * 60_000) return failed("Schedule up to 90 days ahead.");
    sendAt = at;
  }
  const { data: campaign, error } = await db
    .from("campaigns")
    .insert({
      name,
      template_id: template.id,
      variables,
      header_media_path: headerPath,
      status: "scheduled",
      send_at: sendAt.toISOString(),
      created_by: staff.userId
    })
    .select("id")
    .single();
  if (error || !campaign) return failed();
  for (let start = 0; start < recipients.length; start += 1000) {
    const { error: rowsError } = await db
      .from("campaign_recipients")
      .insert(recipients.slice(start, start + 1000).map((recipient) => ({ campaign_id: campaign.id, ...recipient })));
    if (rowsError) {
      await db.from("campaigns").delete().eq("id", campaign.id);
      return failed("The list couldn't be saved. Nothing was sent.");
    }
  }
  await addLog("campaign", `Campaign ${name} was set up for ${recipients.length} people.`, { channel: "whatsapp" });
  refresh();
  return done(
    form.get("when") === "later"
      ? `Scheduled for ${recipients.length} people.`
      : `Sending to ${recipients.length} people. It starts within a minute.`
  );
}

/** Stops a campaign: messages not yet sent stay unsent. */
export async function cancelCampaignAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("campaign");
  if (!isUuid(id)) return failed("That campaign wasn't found.");
  const { data, error } = await serviceClient()
    .from("campaigns")
    .update({ status: "cancelled", finished_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["scheduled", "sending", "paused"])
    .select("name");
  if (error) return failed();
  if (!data?.length) return failed("It has already finished.");
  await addLog("campaign", `Campaign ${data[0]?.name ?? ""} was stopped.`, { channel: "whatsapp" });
  refresh();
  return done("Stopped. Messages already sent can't be called back.");
}

/** Tries a campaign that's on hold or paused again, now. */
export async function resumeCampaignAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("campaign");
  if (!isUuid(id)) return failed("That campaign wasn't found.");
  const { data, error } = await serviceClient()
    .from("campaigns")
    .update({ status: "sending", ...noHold })
    .eq("id", id)
    .in("status", ["sending", "paused"])
    .select("name");
  if (error) return failed();
  if (!data?.length) return failed("It isn't on hold any more.");
  await addLog("campaign", `Campaign ${data[0]?.name ?? ""} was continued.`, { channel: "whatsapp" });
  refresh();
  return done("Trying again within a minute.");
}

/** Sends a finished campaign once more to everyone it failed for. Opt-outs were skipped, not failed, so they stay out. */
export async function resendFailedAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("campaign");
  if (!isUuid(id)) return failed("That campaign wasn't found.");
  const db = serviceClient();
  const { data: campaign } = await db.from("campaigns").select("name, status").eq("id", id).maybeSingle();
  if (campaign?.status !== "done") return failed("Wait until the campaign has finished.");
  const { count, error } = await db
    .from("campaign_recipients")
    .update({ status: "pending", error: "", meta_id: null, sent_at: null, tries: 0 }, { count: "exact" })
    .eq("campaign_id", id)
    .eq("status", "failed");
  if (error) return failed();
  if (!count) return failed("Nobody is left to send it to.");
  const { error: startError } = await db
    .from("campaigns")
    .update({ status: "sending", finished_at: null, ...noHold })
    .eq("id", id)
    .eq("status", "done");
  if (startError) return failed();
  await addLog("campaign", `Campaign ${campaign.name} is being sent again to ${count} people it failed for.`, {
    channel: "whatsapp"
  });
  refresh();
  return done(`Sending again to ${count} ${count === 1 ? "person" : "people"}. It starts within a minute.`);
}
