import "server-only";

/** The Console's public address, no trailing slash. Payment links are built from it. */
export function siteUrl() {
  return (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** The same key as SyncNine's: it opens SyncNine's /api/studio for the Console, and the Console's for the backup tool. */
export function studioKey() {
  return process.env.STUDIO_KEY ?? "";
}

const localAddress = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/** SyncNine's address, where clients sign in. Only https, except when both run on someone's own computer. */
export function syncnineUrl() {
  const value = (process.env.SYNCNINE_URL ?? "").trim().replace(/\/+$/, "");
  if (localAddress.test(value) && localAddress.test(siteUrl())) return value;
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(value) ? value : "";
}
