import "server-only";
import { readCappedBytes } from "@/lib/body";
import type { WhatsAppAccount } from "@/lib/connections";
import { graphHosts } from "@/lib/env";
import { graph, graphList } from "@/lib/meta/graph";
import type { TemplateComponent } from "@/lib/templates";

/* Message bodies (Cloud API, POST /<PHONE_NUMBER_ID>/messages). Pure, so they can be tested. -------------------- */

export function textMessage(to: string, body: string) {
  return { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body } };
}

export type TemplateParameters = { header?: { type: "image" | "video" | "document"; link: string }; body: string[] };

export function templateMessage(to: string, name: string, language: string, parameters: TemplateParameters) {
  const components: object[] = [];
  if (parameters.header) {
    components.push({
      type: "header",
      parameters: [{ type: parameters.header.type, [parameters.header.type]: { link: parameters.header.link } }]
    });
  }
  if (parameters.body.length > 0) {
    components.push({ type: "body", parameters: parameters.body.map((text) => ({ type: "text", text })) });
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: { name, language: { code: language }, ...(components.length > 0 ? { components } : {}) }
  };
}

export function mediaMessage(
  to: string,
  type: "image" | "video" | "document" | "audio",
  mediaId: string,
  caption = "",
  filename = ""
) {
  const media: Record<string, string> = { id: mediaId };
  if (caption && type !== "audio") media.caption = caption;
  if (filename && type === "document") media.filename = filename;
  return { messaging_product: "whatsapp", recipient_type: "individual", to, type, [type]: media };
}

/** A published Flow sent as an interactive message (flow_message_version "3"). */
export function flowMessage(
  to: string,
  flow: { metaId: string; token: string; body: string; cta: string; firstScreen: string }
) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "flow",
      body: { text: flow.body },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_token: flow.token,
          flow_id: flow.metaId,
          flow_cta: flow.cta,
          flow_action: "navigate",
          flow_action_payload: { screen: flow.firstScreen }
        }
      }
    }
  };
}

/* Calls ------------------------------------------------------------------------------------------------------------- */

export async function sendMessage(account: WhatsAppAccount, body: object) {
  const result = await graph<{ messages?: { id?: string }[] }>(`${account.phoneNumberId}/messages`, {
    token: account.token,
    json: body,
    sends: true
  });
  if (!result.ok) return result;
  const id = result.data.messages?.[0]?.id;
  return id
    ? { ok: true as const, data: { id } }
    : {
        ok: false as const,
        error: { status: 200, code: 0, subcode: 0, message: "Meta accepted the message but returned no id." }
      };
}

export type PhoneNumberInfo = {
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  code_verification_status?: string;
  name_status?: string;
  platform_type?: string;
  throughput?: { level?: string };
};

export function phoneNumberInfo(account: Pick<WhatsAppAccount, "phoneNumberId" | "token">) {
  return graph<PhoneNumberInfo>(account.phoneNumberId, {
    token: account.token,
    query: {
      fields:
        "display_phone_number,verified_name,quality_rating,code_verification_status,name_status,platform_type,throughput"
    }
  });
}

/** Subscribes the Meta app to the WhatsApp Business Account's webhooks. */
export function subscribeApp(account: WhatsAppAccount) {
  return graph<{ success?: boolean }>(`${account.wabaId}/subscribed_apps`, { token: account.token, method: "POST" });
}

export function subscribedApps(account: WhatsAppAccount) {
  return graphList<{ whatsapp_business_api_data?: { id?: string; name?: string } }>(
    `${account.wabaId}/subscribed_apps`,
    { token: account.token }
  );
}

export type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  rejected_reason?: string;
  components?: TemplateComponent[];
};

export function listTemplates(account: WhatsAppAccount) {
  return graphList<MetaTemplate>(`${account.wabaId}/message_templates`, {
    token: account.token,
    query: { fields: "id,name,language,category,status,rejected_reason,components", limit: 100 },
    maxPages: 10
  });
}

export function createTemplate(
  account: WhatsAppAccount,
  template: { name: string; language: string; category: string; components: object[] }
) {
  return graph<{ id: string; status?: string; category?: string }>(`${account.wabaId}/message_templates`, {
    token: account.token,
    json: template
  });
}

export function deleteTemplate(account: WhatsAppAccount, name: string, metaId?: string | null) {
  return graph<{ success?: boolean }>(`${account.wabaId}/message_templates`, {
    token: account.token,
    method: "DELETE",
    query: { name, ...(metaId ? { hsm_id: metaId } : {}) }
  });
}

/** Uploads a file for sending in a chat. Returns Meta's media id. */
export function uploadMedia(account: WhatsAppAccount, file: Blob, filename: string) {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", file.type);
  form.set("file", file, filename);
  return graph<{ id: string }>(`${account.phoneNumberId}/media`, { token: account.token, form });
}

/** Meta's file hosts. The WhatsApp access token goes with the download, so it is only ever sent to these. */
export function isMetaFileUrl(value: string) {
  try {
    const url = new URL(value);
    // The tests' stand-in for Meta, on this computer.
    const { facebook } = graphHosts();
    if (facebook.startsWith("http://") && url.origin === facebook) return true;
    return (
      url.protocol === "https:" &&
      /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

/** A received file: Meta's short-lived download address, then the bytes (which need the same token). */
export async function downloadMedia(account: Pick<WhatsAppAccount, "token">, mediaId: string, maxBytes: number) {
  const refused = (message: string) => ({ ok: false as const, error: { status: 0, code: 0, subcode: 0, message } });
  if (!/^\d{1,30}$/.test(mediaId)) return refused("The file's id wasn't recognised.");
  const info = await graph<{ url?: string; mime_type?: string; file_size?: number }>(mediaId, { token: account.token });
  if (!info.ok) return info;
  if (!info.data.url || (info.data.file_size ?? 0) > maxBytes) return refused("The file is too large to keep.");
  if (!isMetaFileUrl(info.data.url)) return refused("Meta gave a download address SyncNine doesn't recognise.");
  try {
    const response = await fetch(info.data.url, {
      headers: { Authorization: `Bearer ${account.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) {
      return {
        ok: false as const,
        error: { status: response.status, code: 0, subcode: 0, message: "Download failed." }
      };
    }
    const bytes = await readCappedBytes(response, maxBytes);
    if (!bytes) return refused("The file is too large to keep.");
    const mime = info.data.mime_type ?? response.headers.get("content-type") ?? "";
    return { ok: true as const, data: { blob: new Blob([bytes], { type: mime }), mime } };
  } catch {
    return { ok: false as const, error: { status: 0, code: 0, subcode: 0, message: "Download failed." } };
  }
}

/**
 * Uploads a sample file for a template's media header through Meta's Resumable Upload API and returns its handle:
 * POST /<APP_ID>/uploads starts a session ("upload:<id>"), then POST /upload:<id> with "Authorization: OAuth" and
 * file_offset 0 sends the bytes and returns { h }.
 */
export async function uploadTemplateSample(appId: string, token: string, file: Blob, filename: string) {
  const session = await graph<{ id?: string }>(`${appId}/uploads`, {
    token,
    method: "POST",
    query: { file_name: filename, file_length: file.size, file_type: file.type }
  });
  if (!session.ok) return session;
  if (!session.data.id?.startsWith("upload:")) {
    return {
      ok: false as const,
      error: { status: 200, code: 0, subcode: 0, message: "Meta didn't start the upload." }
    };
  }
  const upload = await graph<{ h?: string }>(session.data.id, {
    token,
    scheme: "OAuth",
    method: "POST",
    headers: { file_offset: "0" },
    body: file
  });
  if (!upload.ok) return upload;
  return upload.data.h
    ? { ok: true as const, data: { handle: upload.data.h } }
    : { ok: false as const, error: { status: 200, code: 0, subcode: 0, message: "Meta returned no file handle." } };
}

/* Flows ---------------------------------------------------------------------------------------------------------- */

export type FlowValidationError = { error?: string; message?: string; line_start?: number };

export function createFlow(account: WhatsAppAccount, name: string, category: string) {
  return graph<{ id: string; validation_errors?: FlowValidationError[] }>(`${account.wabaId}/flows`, {
    token: account.token,
    json: { name, categories: [category] }
  });
}

export function uploadFlowJson(account: WhatsAppAccount, flowId: string, json: object) {
  const form = new FormData();
  form.set("name", "flow.json");
  form.set("asset_type", "FLOW_JSON");
  form.set("file", new Blob([JSON.stringify(json)], { type: "application/json" }), "flow.json");
  return graph<{ success?: boolean; validation_errors?: FlowValidationError[] }>(`${flowId}/assets`, {
    token: account.token,
    form
  });
}

export function publishFlow(account: WhatsAppAccount, flowId: string) {
  return graph<{ success?: boolean }>(`${flowId}/publish`, { token: account.token, method: "POST" });
}

export function deprecateFlow(account: WhatsAppAccount, flowId: string) {
  return graph<{ success?: boolean }>(`${flowId}/deprecate`, { token: account.token, method: "POST" });
}

export function deleteFlow(account: WhatsAppAccount, flowId: string) {
  return graph<{ success?: boolean }>(flowId, { token: account.token, method: "DELETE" });
}

export function flowStatus(account: WhatsAppAccount, flowId: string) {
  return graph<{ id: string; status?: string; validation_errors?: FlowValidationError[] }>(flowId, {
    token: account.token,
    query: { fields: "id,name,status,validation_errors" }
  });
}
