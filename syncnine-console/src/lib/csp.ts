/**
 * The Content-Security-Policy for one response. Scripts need this request's nonce. Supabase (live inbox updates) is
 * the only other origin the page talks to. QR codes are inline SVG. The console is never shown in a frame.
 */
export function contentSecurityPolicy({ nonce, dev }: { nonce: string; dev: boolean }) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src 'none'",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"])
  ].join("; ");
}
