import "server-only";
import { whatsappConfig } from "@/lib/env";

/**
 * Sends a one-time code through Meta's WhatsApp Cloud API, using an approved authentication template with a
 * "Copy code" button. The code goes in both the body and the button, as Meta's template requires.
 * Never logs the number or the code.
 */
export async function sendWhatsAppCode(phone: string, code: string): Promise<boolean> {
  const config = whatsappConfig();
  if (!config) return false;
  const response = await fetch(`https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(whatsAppCodeMessage(phone, code, config.template, config.language)),
    cache: "no-store"
  }).catch(() => null);
  if (!response?.ok) {
    console.error(`WhatsApp code not sent (status ${response?.status ?? "network error"})`);
    return false;
  }
  return true;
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
