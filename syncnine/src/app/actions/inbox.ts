"use server";

import { refresh } from "next/cache";
import { normalizePhone } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid, stillUploading, uploadedFiles } from "@/lib/forms";
import { captureLead } from "@/lib/lead-capture";
import {
  ensureConversation,
  loadConversation,
  sendDirectReply,
  sendWhatsAppFile,
  sendWhatsAppFlow,
  sendWhatsAppTemplate,
  sendWhatsAppText
} from "@/lib/outbound";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";
import { serviceClient, staffClient } from "@/lib/supabase/server";
import { readTemplateChoice } from "@/lib/template-choice";

/** A reply typed in a chat: text (or a file on WhatsApp). */
export async function replyAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = form.get("conversation");
  if (!isUuid(id)) return failed("That chat wasn't found.");
  if (stillUploading(form)) return failed("Wait for the file to finish uploading.");
  const chat = await loadConversation(id);
  if (!chat) return failed("That chat wasn't found.");
  const options = { sender: "team" as const, sentBy: staff.userId };
  let result: Awaited<ReturnType<typeof sendWhatsAppText>>;
  if (chat.channel === "whatsapp") {
    const text = field(form, "text", 4096);
    const [file] = uploadedFiles(form, "media", 1);
    if (file) result = await sendWhatsAppFile(id, file, text.slice(0, 1024), options);
    else if (!text) return failed("Write a message.");
    else result = await sendWhatsAppText(id, text, options);
  } else {
    const text = field(form, "text", 1000);
    if (!text) return failed("Write a message.");
    result = await sendDirectReply(id, text, options);
  }
  await serviceClient().from("conversations").update({ unread: 0 }).eq("id", id);
  refresh();
  return result.ok ? done("Sent.") : failed(result.error);
}

/** An approved template in a WhatsApp chat (the only thing allowed after 24 hours). */
export async function chatTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = form.get("conversation");
  if (!isUuid(id)) return failed("That chat wasn't found.");
  if (stillUploading(form)) return failed("Wait for the file to finish uploading.");
  const chat = await loadConversation(id);
  if (chat?.channel !== "whatsapp") return failed("That chat wasn't found.");
  const choice = await readTemplateChoice(form);
  if ("error" in choice) return failed(choice.error);
  const settings = await getSettings();
  const result = await sendWhatsAppTemplate(chat.contacts.external_id, choice.template, choice.parameters, {
    sender: "team",
    sentBy: staff.userId,
    optInOnly: settings.opt_in_only
  });
  refresh();
  return result.ok ? done("Template sent.") : failed(result.error);
}

/** A published flow in a WhatsApp chat. */
export async function chatFlowAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = form.get("conversation");
  const flowId = form.get("flow");
  if (!isUuid(id) || !isUuid(flowId)) return failed("Choose a form.");
  const chat = await loadConversation(id);
  if (chat?.channel !== "whatsapp") return failed("That chat wasn't found.");
  const { data: flow } = await serviceClient()
    .from("flows")
    .select("id, meta_id, name, status, screens")
    .eq("id", flowId)
    .maybeSingle();
  if (!flow) return failed("That form wasn't found.");
  const result = await sendWhatsAppFlow(chat.contacts.external_id, flow, {
    sender: "team",
    sentBy: staff.userId,
    body: field(form, "body", 1024),
    cta: field(form, "cta", 30)
  });
  refresh();
  return result.ok ? done("Form sent.") : failed(result.error);
}

const statuses = new Set(["open", "pending", "resolved"]);

/** Status, who handles the chat, and the Lead tick, which adds them to Leads. Agents may do all three. */
export async function updateChatAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const id = form.get("conversation");
  if (!isUuid(id)) return failed("That chat wasn't found.");
  const status = field(form, "status", 20);
  const assignee = field(form, "assignee", 40);
  if (!statuses.has(status)) return failed("Choose a status.");
  if (assignee && !isUuid(assignee)) return failed("Choose who handles it.");
  const supabase = await staffClient();
  const { error } = await supabase
    .from("conversations")
    .update({ status, assignee: assignee || null })
    .eq("id", id);
  if (error) return failed();
  const contact = field(form, "contact", 40);
  if (isUuid(contact) && form.get("lead") === "on") {
    const lead = await captureLead({ source: "chat", contactId: contact, actor: staff.userId });
    if (!lead) return failed("The chat was saved, but the lead wasn't. Please try again.");
    refresh();
    return done("Saved, and added to Leads.");
  }
  refresh();
  return done("Saved.");
}

/** Opening a chat marks it read. */
export async function markReadAction(conversationId: string) {
  await requireStaff();
  if (!isUuid(conversationId)) return;
  const supabase = await staffClient();
  await supabase.from("conversations").update({ unread: 0 }).eq("id", conversationId).gt("unread", 0);
}

/** Direct message: an approved template to any number. */
export async function directTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  if (stillUploading(form)) return failed("Wait for the file to finish uploading.");
  const phone = normalizePhone(field(form, "phone", 30));
  if (!phone) return failed("Type the number with its country code, like 919876543210.");
  const choice = await readTemplateChoice(form);
  if ("error" in choice) return failed(choice.error);
  const settings = await getSettings();
  const result = await sendWhatsAppTemplate(phone, choice.template, choice.parameters, {
    sender: "team",
    sentBy: staff.userId,
    name: field(form, "name", 120),
    optInOnly: settings.opt_in_only,
    note: `Direct message, template ${choice.template.name}`
  });
  refresh();
  return result.ok ? done(`Sent to +${phone}.`) : failed(result.error);
}

/** Direct message: free text, which WhatsApp allows only within 24 hours of the customer's last message. */
export async function directTextAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const phone = normalizePhone(field(form, "phone", 30));
  if (!phone) return failed("Type the number with its country code, like 919876543210.");
  const text = field(form, "text", 4096);
  if (!text) return failed("Write a message.");
  const { conversationId } = await ensureConversation("whatsapp", phone, field(form, "name", 120));
  const result = await sendWhatsAppText(conversationId, text, {
    sender: "team",
    sentBy: staff.userId,
    note: "Direct message"
  });
  refresh();
  return result.ok ? done(`Sent to +${phone}.`) : failed(result.error);
}
