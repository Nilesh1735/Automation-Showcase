import "server-only";
import { whatsappBillTemplate, whatsappConfig } from "@/lib/env";

/**
 * Sends a one-time code through Meta's WhatsApp Cloud API, using an approved authentication template with a
 * "Copy code" button. The code goes in both the body and the button, as Meta's template requires.
 * Never logs the number or the code.
 */
export async function sendWhatsAppCode(phone: string, code: string): Promise<boolean> {
  const config = whatsappConfig();
  if (!config) return false;
  const sent = await postMessage(config, whatsAppCodeMessage(phone, code, config.template, config.language));
  if (sent !== true) console.error(`WhatsApp code not sent (status ${sent})`);
  return sent === true;
}

/** The request body for an authentication template message. `phone` is +91 and ten digits. */
export function whatsAppCodeMessage(phone: string, code: string, template: string, language: string) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: phone.replace(/^\+/, ""),
    type: "template",
    template: {
      name: template,
      language: { code: language },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }
      ]
    }
  };
}

/**
 * Sends a paid order's bill link through the bill template (WHATSAPP_BILL_TEMPLATE). Its body takes four values in
 * order: the restaurant's name, the order number, the total and the bill link. Does nothing when the template or the
 * WhatsApp settings are missing. Never logs the number or the message.
 */
export async function sendWhatsAppBill(phone: string, values: string[]): Promise<boolean> {
  const config = whatsappConfig();
  const template = whatsappBillTemplate();
  if (!config || !template) return false;
  const sent = await postMessage(config, whatsAppBillMessage(phone, values, template.name, template.language));
  if (sent !== true) console.error(`WhatsApp bill not sent (status ${sent})`);
  return sent === true;
}

/** The request body for the bill template message. `phone` is +91 and ten digits. */
export function whatsAppBillMessage(phone: string, values: string[], template: string, language: string) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: phone.replace(/^\+/, ""),
    type: "template",
    template: {
      name: template,
      language: { code: language },
      components: [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }]
    }
  };
}

async function postMessage(
  config: NonNullable<ReturnType<typeof whatsappConfig>>,
  body: object
): Promise<true | number | "network error"> {
  const response = await fetch(`https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store"
  }).catch(() => null);
  if (!response) return "network error";
  return response.ok ? true : response.status;
}
