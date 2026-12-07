// Security headers and redirects for Cloudflare Pages, written into out/_headers and out/_redirects after
// the build by scripts/write-cloudflare-files.mjs.

/**
 * Content Security Policy. Everything comes from this site (Schibsted Grotesk is self-hosted by next/font/local),
 * except Google Analytics and the Meta Pixel when the build has their IDs: their hosts are added only then, and the
 * scripts load only after the visitor accepts the cookie message. The pages are static files, so a per-request nonce
 * isn't possible; Next.js puts its page data in inline scripts, which is why script-src allows 'unsafe-inline'.
 * The sample builds render what a visitor types as text only (React escapes it), never as HTML.
 */
export function contentSecurityPolicy(env = process.env) {
  const googleAnalytics = /^G-[A-Z0-9]{4,20}$/.test(env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ?? "");
  const metaPixel = /^\d{8,20}$/.test(env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "");
  const withSources = (directive, sources) => [directive, ...sources.filter(Boolean)].join(" ");

  return [
    "default-src 'self'",
    withSources("script-src 'self' 'unsafe-inline'", [
      googleAnalytics && "https://*.googletagmanager.com",
      metaPixel && "https://connect.facebook.net"
    ]),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    withSources("img-src 'self' data:", [
      googleAnalytics && "https://*.google-analytics.com https://*.googletagmanager.com",
      metaPixel && "https://www.facebook.com"
    ]),
    "font-src 'self'",
    withSources("connect-src 'self'", [
      googleAnalytics && "https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
      metaPixel && "https://www.facebook.com https://connect.facebook.net"
    ]),
    "manifest-src 'self'",
    "media-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join("; ");
}

/** Security headers on every page. The hub is never shown inside another site's frame. */
export const securityHeaders = (env = process.env) => [
  ["Content-Security-Policy", contentSecurityPolicy(env)],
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
