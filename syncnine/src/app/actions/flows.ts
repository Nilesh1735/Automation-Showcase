"use server";

import { refresh } from "next/cache";
import { whatsappAccount } from "@/lib/connections";
import { normalizePhone } from "@/lib/domain";
import {
  type FlowCategory,
  type FlowField,
  type FlowFieldType,
  type FlowScreen,
  flowCategories,
  flowFieldTypes,
  flowJson,
  flowProblem
} from "@/lib/flows";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import {
  createFlow,
  deleteFlow,
  deprecateFlow,
  type FlowValidationError,
  flowStatus,
  publishFlow,
  uploadFlowJson
} from "@/lib/meta/whatsapp";
import { sendWhatsAppFlow } from "@/lib/outbound";
import { requireStaff, staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const adminsOnly = "Only owners and admins can change forms.";

const describeErrors = (errors: FlowValidationError[] | undefined) =>
  (errors ?? [])
    .map((error) => error.message || error.error || "")
    .filter(Boolean)
    .join(" ")
    .slice(0, 2000);

/** Builds a one-screen form, creates it on Meta, uploads its Flow JSON and publishes it if asked. */
export async function createFlowAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  if (!account) return failed("Connect WhatsApp in API setup first.");
  const name = field(form, "name", 80);
  const category = field(form, "category", 30) as FlowCategory;
  if (!name) return failed("Name the form.");
  if (!flowCategories.includes(category)) return failed("Choose a category.");
  const fields: FlowField[] = [];
  for (let index = 0; index < 12; index += 1) {
    const label = field(form, `field_label_${index}`, 60);
    if (!label) continue;
    const type = field(form, `field_type_${index}`, 20) as FlowFieldType;
    if (!flowFieldTypes.includes(type)) return failed("Choose a type for every field.");
    fields.push({
      label,
      type,
      required: form.get(`field_required_${index}`) === "on",
      options: field(form, `field_options_${index}`, 1000)
        .split(/[,\n]/)
        .map((option) => option.trim())
        .filter(Boolean)
        .slice(0, 21)
    });
  }
  const screen: FlowScreen = {
    title: field(form, "title", 60),
    intro: field(form, "intro", 4096),
    button: field(form, "button", 60),
    fields
  };
  const problem = flowProblem(screen);
  if (problem) return failed(problem);
  const json = flowJson(screen);
  const created = await createFlow(account, name, category);
  if (!created.ok) return failed(`Meta didn't create the form: ${explainGraphError(created.error)}`);
  const uploaded = await uploadFlowJson(account, created.data.id, json);
  const uploadErrors = uploaded.ok
    ? describeErrors(uploaded.data.validation_errors)
    : explainGraphError(uploaded.error);
  let status = "DRAFT";
  let publishNote = "";
  if (!uploadErrors && form.get("publish") === "on") {
    const published = await publishFlow(account, created.data.id);
    if (published.ok) status = "PUBLISHED";
    else publishNote = ` It wasn't published: ${explainGraphError(published.error)}`;
  }
  const { error } = await serviceClient()
    .from("flows")
    .insert({
      meta_id: created.data.id,
      name,
      category,
      status,
      screens: [screen],
      flow_json: json,
      errors: uploadErrors
    });
  if (error) return failed("Meta has the form, but it couldn't be saved here.");
  await addLog("flows", `Form ${name} was created${status === "PUBLISHED" ? " and published" : ""}.`, {
    channel: "whatsapp"
  });
  refresh();
  if (uploadErrors) return failed(`Created as a draft, but Meta found problems: ${uploadErrors}`);
  return done(
    status === "PUBLISHED" ? "Created and published. It can be sent now." : `Created as a draft.${publishNote}`
  );
}

async function flowFor(form: FormData) {
  const id = form.get("flow");
  if (!isUuid(id)) return null;
  const { data } = await serviceClient()
    .from("flows")
    .select("id, meta_id, name, status, screens")
    .eq("id", id)
    .maybeSingle();
  return data;
}

export async function publishFlowAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  const flow = await flowFor(form);
  if (!account || !flow?.meta_id) return failed("That form wasn't found.");
  const result = await publishFlow(account, flow.meta_id);
  if (!result.ok) return failed(explainGraphError(result.error));
  await serviceClient().from("flows").update({ status: "PUBLISHED", errors: "" }).eq("id", flow.id);
  await addLog("flows", `Form ${flow.name} was published.`, { channel: "whatsapp" });
  refresh();
  return done("Published. Published forms can't be edited, only retired.");
}

export async function deprecateFlowAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  const flow = await flowFor(form);
  if (!account || !flow?.meta_id) return failed("That form wasn't found.");
  const result = await deprecateFlow(account, flow.meta_id);
  if (!result.ok) return failed(explainGraphError(result.error));
  await serviceClient().from("flows").update({ status: "DEPRECATED" }).eq("id", flow.id);
  await addLog("flows", `Form ${flow.name} was retired.`, { channel: "whatsapp" });
  refresh();
  return done("Retired. It can't be sent any more.");
}

/** Drafts are deleted on Meta too; published or retired forms stay on Meta and are removed here only. */
export async function deleteFlowAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const flow = await flowFor(form);
  if (!flow) return failed("That form wasn't found.");
  if (flow.status === "PUBLISHED") return failed("Retire it first.");
  if (flow.status === "DRAFT" && flow.meta_id) {
    const account = await whatsappAccount();
    if (account) {
      const result = await deleteFlow(account, flow.meta_id);
      if (!result.ok && result.error.status !== 404) return failed(explainGraphError(result.error));
    }
  }
  const { error } = await serviceClient().from("flows").delete().eq("id", flow.id);
  if (error) return failed();
  refresh();
  return done("Deleted.");
}

/** Brings the form's status and any problems Meta found. */
export async function checkFlowAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  const flow = await flowFor(form);
  if (!account || !flow?.meta_id) return failed("That form wasn't found.");
  const result = await flowStatus(account, flow.meta_id);
  if (!result.ok) return failed(explainGraphError(result.error));
  const status = result.data.status ?? flow.status;
  const errors = describeErrors(result.data.validation_errors);
  await serviceClient().from("flows").update({ status, errors }).eq("id", flow.id);
  refresh();
  return errors ? failed(errors) : done(`Status: ${status.toLowerCase()}.`);
}

/** Sends a published form to a number that wrote in within 24 hours. */
export async function sendFlowAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const flow = await flowFor(form);
  if (!flow) return failed("Choose a form.");
  const phone = normalizePhone(field(form, "phone", 30));
  if (!phone) return failed("Type the number with its country code, like 919876543210.");
  const result = await sendWhatsAppFlow(phone, flow, {
    sender: "team",
    sentBy: staff.userId,
    body: field(form, "body", 1024),
    cta: field(form, "cta", 30)
  });
  refresh();
  return result.ok ? done(`Sent to +${phone}.`) : failed(result.error);
}
