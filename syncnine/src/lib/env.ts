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

/** 32 random bytes, base64. Seals tokens and app secrets before they are stored. */
export function encryptionKey() {
  return required("SYNCNINE_ENCRYPTION_KEY");
}

/** Shared by the Worker's cron trigger and /api/cron/tick. */
export function cronSecret() {
  return process.env.CRON_SECRET ?? "";
}

/** The public address of this copy, no trailing slash. Webhook and sign-in addresses are built from it. */
export function siteUrl() {
  return (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Meta's Graph API version. Override with META_GRAPH_VERSION when Meta retires this one. */
export function graphVersion() {
  const value = process.env.META_GRAPH_VERSION ?? "";
  return /^v\d{2}\.\d$/.test(value) ? value : "v27.0";
}

/**
 * Where Graph API calls go. Only tests change these, to point at a local stand-in for Meta; on a real copy they stay
 * unset. A non-https address is refused outside development so a stray setting can't send tokens in the clear.
 */
export function graphHosts() {
  const pick = (value: string | undefined, fallback: string) => {
    if (!value) return fallback;
    const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(value);
    return value.startsWith("https://") || (local && process.env.NODE_ENV !== "production") ? value : fallback;
  };
  return {
    facebook: pick(process.env.META_GRAPH_BASE_URL, "https://graph.facebook.com"),
    instagram: pick(process.env.META_IG_GRAPH_BASE_URL, "https://graph.instagram.com"),
    instagramOauth: pick(process.env.META_IG_OAUTH_BASE_URL, "https://api.instagram.com"),
    dialog: pick(process.env.META_DIALOG_BASE_URL, "https://www.facebook.com"),
    instagramDialog: pick(process.env.META_IG_DIALOG_BASE_URL, "https://www.instagram.com")
  };
}

/**
 * The SyncNine Console's address, for copies sold as a subscription (with LICENSE_KEY). Empty on the Studio's own
 * copy. Only https, except a local address in development.
 */
export function consoleUrl() {
  const value = (process.env.CONSOLE_URL ?? "").trim().replace(/\/+$/, "");
  if (!value) return "";
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(value);
  if (local && process.env.NODE_ENV !== "production") return value;
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(value) ? value : "";
}

/** This copy's licence key from the console (a secret). */
export function licenseKey() {
  const value = (process.env.LICENSE_KEY ?? "").trim();
  return /^snl_[A-Za-z0-9_-]{43}$/.test(value) ? value : "";
}

/** How many campaign messages one scheduler run sends. Keep it under the Workers plan's subrequest limit. */
export function campaignBatchSize() {
  const value = Number(process.env.CAMPAIGN_BATCH_SIZE);
  return Number.isInteger(value) && value > 0 && value <= 500 ? value : 40;
}
