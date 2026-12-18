/**
 * The Content-Security-Policy for one response. Scripts need this request's nonce. Supabase (live inbox updates) is
 * the only other origin the page talks to; pictures may come from Supabase Storage links and Meta's CDNs. SyncNine
 * is never shown in a frame.
 */
export function contentSecurityPolicy({ nonce, dev }: { nonce: string; dev: boolean }) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://www.facebook.com https://www.instagram.com",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"])
  ].join("; ");
}
