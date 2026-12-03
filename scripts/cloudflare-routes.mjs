// Security headers and redirects for Cloudflare Pages, written into out/_headers and out/_redirects after
// the build by scripts/write-cloudflare-files.mjs.

/**
 * Content Security Policy: everything comes from this site. No third-party scripts, styles, fonts, images or
 * connections (Schibsted Grotesk is self-hosted by next/font/local). The pages are static files, so a per-request nonce isn't
 * possible; Next.js puts its page data in inline scripts, which is why script-src allows 'unsafe-inline'.
 * The sample builds render what a visitor types as text only (React escapes it), never as HTML.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "media-src 'none'",
  "worker-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join("; ");

/** Security headers on every page. The hub is never shown inside another site's frame. */
export const securityHeaders = [
  ["Content-Security-Policy", contentSecurityPolicy],
  ["Strict-Transport-Security", "max-age=63072000; includeSubDomains"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["X-Frame-Options", "DENY"],
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()"]
];

/** [from, to, status] in Cloudflare's _redirects format. Exact addresses first, then the ones with a splat (*). */
export const redirects = [
  // Terms and privacy live on the main Studio site.
  ["/terms", "https://agentninestudio.com/terms", 301],
  ["/privacy", "https://agentninestudio.com/privacy", 301],
  // /showcase on its own has no page; the sample builds live under it.
  ["/showcase", "/", 301],
  // Build pages from before December 2026 go home.
  ["/builds", "/", 301],
  ["/builds/*", "/", 301]
];
