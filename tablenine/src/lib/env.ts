import "server-only";

/** Reads a required setting, with a message that names it when it's missing. */
function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env.local (see .env.example).`);
  return value;
}

export function supabaseUrl() {
  return required("NEXT_PUBLIC_SUPABASE_URL");
}

export function supabasePublishableKey() {
  return required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
}

export function supabaseSecretKey() {
  return required("SUPABASE_SECRET_KEY");
}

/**
 * "demo": the code is shown on screen and nothing is sent (for the sales demo only, needs TABLENINE_DEMO=1).
 * "whatsapp": TableNine sends the code through Meta's WhatsApp Cloud API (needs the WHATSAPP_ settings).
 */
export function otpMode(): "demo" | "whatsapp" {
  return process.env.OTP_MODE === "whatsapp" ? "whatsapp" : "demo";
}

/** Meta WhatsApp Cloud API settings, or null when the token or phone number id is missing. */
export function whatsappConfig() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) return null;
  return {
    token,
    phoneNumberId,
    template: process.env.WHATSAPP_TEMPLATE_NAME || "tablenine_code",
    language: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en",
    apiVersion: process.env.WHATSAPP_API_VERSION || "v26.0"
  };
}

/**
 * The approved template for sending a paid bill on WhatsApp, or null when it isn't set up. Off on the showcase
 * (OTP_MODE=demo), where numbers aren't proven.
 */
export function whatsappBillTemplate() {
  const name = process.env.WHATSAPP_BILL_TEMPLATE;
  if (!name || otpMode() !== "whatsapp") return null;
  return { name, language: process.env.WHATSAPP_BILL_TEMPLATE_LANGUAGE || "en" };
}

/**
 * The most WhatsApp codes the whole site sends in 24 hours (WHATSAPP_DAILY_CODE_LIMIT, default 300): a ceiling on
 * what codes can cost. Codes shown on screen in the demo are never counted.
 */
export function whatsappDailyCodeLimit() {
  const value = Number(process.env.WHATSAPP_DAILY_CODE_LIMIT);
  return Number.isInteger(value) && value > 0 ? value : 300;
}

export function otpSecret() {
  return required("OTP_SECRET");
}

/** Whether OTP_SECRET is set. Without it codes can't be signed, so the number check stays off. */
export function hasOtpSecret() {
  return Boolean(process.env.OTP_SECRET);
}

export function isDemo() {
  return process.env.TABLENINE_DEMO === "1";
}

/**
 * The public read-only staff view (/staff-view) for the showcase. Its own switch, so a restaurant's copy never shows
 * its kitchen board to the public just because it was set up from the showcase's settings.
 */
export function staffViewPublic() {
  return isDemo() && process.env.TABLENINE_STAFF_VIEW === "1";
}

export function razorpayKeys() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  return keyId && keySecret ? { keyId, keySecret } : null;
}

export function razorpayWebhookSecret() {
  return process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
}

/** The address printed in QR codes. Read when a page renders, so one build works on any address. */
export function siteUrl() {
  return (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}
