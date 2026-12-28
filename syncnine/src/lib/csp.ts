/**
 * The Content-Security-Policy for one response. Scripts need this request's nonce. The page talks to its own address
 * only, also over a websocket for live inbox updates (named here because older Safaris don't count it as "self").
 * Pictures may come from Meta's CDNs. SyncNine is never shown in a frame.
 */
export function contentSecurityPolicy({ nonce, host, dev }: { nonce: string; host: string; dev: boolean }) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self'",
    `connect-src 'self'${/^[a-z0-9.-]+(:\d+)?$/i.test(host) ? ` ${local ? "ws" : "wss"}://${host}` : ""}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://www.facebook.com https://www.instagram.com",
    "frame-ancestors 'none'",
    ...(local ? [] : ["upgrade-insecure-requests"])
  ].join("; ");
}
