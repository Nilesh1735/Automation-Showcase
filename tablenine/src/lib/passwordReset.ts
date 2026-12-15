/**
 * Staff pages that open without a sign-in: signing in, asking for a password reset link, and the address that link
 * opens. Every other page under /admin needs a staff session (src/proxy.ts).
 */
const publicAdminPaths = new Set(["/admin/login", "/admin/forgot", "/admin/reset/link"]);

export function isPublicAdminPath(path: string) {
  return publicAdminPaths.has(path);
}

/** How the reset link signs someone in, as Supabase records it in the session's `amr` claim. */
const resetMethods = new Set(["recovery", "otp", "magiclink"]);

/**
 * Whether this session came from a password reset link in the last hour. Only then may a new password be set without
 * the current one, so a session left open on a shared phone can't be used to take over the account.
 */
export function isFreshReset(amr: unknown, nowSeconds: number, maxAgeSeconds = 3600) {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    return (
      typeof method === "string" &&
      resetMethods.has(method) &&
      typeof timestamp === "number" &&
      nowSeconds - timestamp >= 0 &&
      nowSeconds - timestamp <= maxAgeSeconds
    );
  });
}
