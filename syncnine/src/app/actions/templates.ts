"use server";

import { refresh } from "next/cache";
import { metaApp, whatsappAccount } from "@/lib/connections";
import { done, failed, type FormState, field, isUuid, stillUploading, uploadedFiles } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { createTemplate, deleteTemplate, listTemplates, uploadTemplateSample } from "@/lib/meta/whatsapp";
import { staffWithRole } from "@/lib/staff";
import { heldLimitText, readMedia } from "@/lib/storage";
import { serviceClient } from "@/lib/supabase/server";
import {
  type ButtonInput,
  type HeaderFormat,
  type TemplateInput,
  templateComponents,
  templateLanguages,
  templateProblem,
  variableCount
} from "@/lib/templates";

const adminsOnly = "Only owners and admins can change templates.";
const categories = new Set(["MARKETING", "UTILITY", "AUTHENTICATION"]);
const headerFormats = new Set(["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"]);
const buttonTypes = new Set(["QUICK_REPLY", "URL", "PHONE_NUMBER"]);

/** Builds a template from the form, uploads a header sample if there is one, and asks Meta to approve it. */
export async function createTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  if (stillUploading(form)) return failed("Wait for the sample file to finish uploading.");
  const account = await whatsappAccount();
  if (!account) return failed("Connect WhatsApp in API setup first.");
  const category = field(form, "category", 20);
  const headerFormat = field(form, "header_format", 10) || "NONE";
  const language = field(form, "language", 10);
  if (!categories.has(category)) return failed("Choose a category.");
  if (!headerFormats.has(headerFormat)) return failed("Choose a header.");
  if (!templateLanguages.some((item) => item.code === language)) return failed("Choose a language.");
  const body = field(form, "body", 1100);
  const buttons: ButtonInput[] = [];
  for (let index = 0; index < 10; index += 1) {
    const type = field(form, `button_type_${index}`, 20);
    const text = field(form, `button_text_${index}`, 60);
    if (!text) continue;
    if (!buttonTypes.has(type)) return failed("Choose each button's kind.");
    buttons.push({ type: type as ButtonInput["type"], text, value: field(form, `button_value_${index}`, 2000) });
  }
  const input: TemplateInput = {
    name: field(form, "name", 512).toLowerCase(),
    language,
    category: category as TemplateInput["category"],
    headerFormat: headerFormat as HeaderFormat,
    headerText: field(form, "header_text", 80),
    headerExample: "",
    headerHandle: "",
    body,
    bodyExamples: Array.from({ length: variableCount(body) }, (_, index) => field(form, `example_${index + 1}`, 200)),
    footer: field(form, "footer", 80),
    buttons
  };
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(headerFormat)) {
    const [file] = uploadedFiles(form, "header_sample", 1);
    if (!file) return failed("Upload a sample file for the header.");
    const blob = await readMedia(file.path);
    if (blob === "too-large") return failed(`Header samples can be up to ${heldLimitText}.`);
    if (!blob) return failed("The sample didn't finish uploading. Please choose it again.");
    const app = await metaApp();
    if (!app.appId)
      return failed("Save the App ID under Meta app and webhook on API setup first. Media samples need it.");
    const handle = await uploadTemplateSample(
      app.appId,
      account.token,
      new Blob([blob], { type: file.mime }),
      file.name
    );
    if (!handle.ok) return failed(`The sample couldn't be uploaded to Meta: ${explainGraphError(handle.error)}`);
    input.headerHandle = handle.data.handle;
  }
  const problem = templateProblem(input);
  if (problem) return failed(problem);
  const components = templateComponents(input);
  const created = await createTemplate(account, {
    name: input.name,
    language: input.language,
    category: input.category,
    components
  });
  if (!created.ok) return failed(`Meta didn't accept the template: ${explainGraphError(created.error)}`);
  const { error } = await serviceClient()
    .from("templates")
    .upsert(
      {
        meta_id: created.data.id,
        name: input.name,
        language: input.language,
        category: created.data.category ?? input.category,
        status: created.data.status ?? "PENDING",
        reason: "",
        components,
        updated_at: new Date().toISOString()
      },
      { onConflict: "name,language" }
    );
  if (error) return failed("Meta has the template, but it couldn't be saved here. Press Sync from Meta.");
  await addLog("templates", `Template ${input.name} (${input.language}) was sent for approval.`, {
    channel: "whatsapp"
  });
  refresh();
  return done(
    `Sent to Meta. Status: ${(created.data.status ?? "PENDING").toLowerCase()}. Approval usually takes minutes, sometimes up to a day.`
  );
}

/** Brings every template from Meta: new ones, status changes and rejection reasons. */
export async function syncTemplatesAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  if (!account) return failed("Connect WhatsApp in API setup first.");
  const result = await listTemplates(account);
  if (!result.ok) return failed(explainGraphError(result.error));
  const db = serviceClient();
  const rows = result.data
    .filter((item) => /^[a-z0-9_]{1,512}$/.test(item.name) && /^[a-z]{2,3}(_[A-Z]{2})?$/.test(item.language))
    .map((item) => ({
      meta_id: item.id,
      name: item.name,
      language: item.language,
      category: categories.has(item.category) ? item.category : "UTILITY",
      status: item.status.slice(0, 32),
      reason: (item.rejected_reason && item.rejected_reason !== "NONE" ? item.rejected_reason : "").slice(0, 500),
      components: item.components ?? [],
      updated_at: new Date().toISOString()
    }));
  if (rows.length > 0) {
    const { error } = await db.from("templates").upsert(rows, { onConflict: "name,language" });
    if (error) return failed();
  }
  // Templates deleted on Meta's side: remove here, or mark them when a campaign still points at them.
  const { data: local } = await db.from("templates").select("id, name, language");
  const remote = new Set(rows.map((row) => `${row.name}/${row.language}`));
  for (const row of local ?? []) {
    if (remote.has(`${row.name}/${row.language}`)) continue;
    const { error } = await db.from("templates").delete().eq("id", row.id);
    if (error) await db.from("templates").update({ status: "DELETED" }).eq("id", row.id);
  }
  await addLog("templates", `Templates synced: ${rows.length} from Meta.`, { channel: "whatsapp" });
  refresh();
  return done(`Synced ${rows.length} template${rows.length === 1 ? "" : "s"} from Meta.`);
}

export async function deleteTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("template");
  if (!isUuid(id)) return failed("That template wasn't found.");
  const db = serviceClient();
  const { data: template } = await db.from("templates").select("id, name, meta_id").eq("id", id).maybeSingle();
  if (!template) return failed("That template wasn't found.");
  const account = await whatsappAccount();
  if (!account) return failed("Connect WhatsApp in API setup first.");
  const result = await deleteTemplate(account, template.name, template.meta_id);
  if (!result.ok && result.error.status !== 404) return failed(explainGraphError(result.error));
  const { error } = await db.from("templates").delete().eq("id", id);
  if (error) await db.from("templates").update({ status: "DELETED" }).eq("id", id);
  await addLog("templates", `Template ${template.name} was deleted.`, { channel: "whatsapp" });
  refresh();
  return done("Deleted. Meta keeps the name blocked for 30 days.");
}
