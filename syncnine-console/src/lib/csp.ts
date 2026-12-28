/**
 * The Content-Security-Policy for one response. Scripts need this request's nonce. The page talks to its own address
 * only. QR codes are inline SVG. The Console is never shown in a frame.
 */
export function contentSecurityPolicy({ nonce, host, dev }: { nonce: string; host: string; dev: boolean }) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src 'none'",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(local ? [] : ["upgrade-insecure-requests"])
  ].join("; ");
}
