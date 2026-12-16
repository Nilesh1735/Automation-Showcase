const turnstileOrigin = "https://challenges.cloudflare.com";

/**
 * The Content-Security-Policy for one response. Scripts need this request's nonce ('strict-dynamic' then lets
 * Razorpay Checkout's script load); Razorpay's frames, Supabase (the kitchen board's live updates) and https dish
 * pictures are allowed. Cloudflare Turnstile's script and frame are allowed only when Turnstile is on. Diner pages
 * may be framed by the listed sites; the staff portal never is.
 */
export function contentSecurityPolicy({
  nonce,
  path,
  frameAncestors,
  dev,
  turnstile = false
}: {
  nonce: string;
  path: string;
  frameAncestors: string;
  dev: boolean;
  turnstile?: boolean;
}) {
  const ancestors = frameAncestors.split(/\s+/).filter((site) => /^https:\/\/[a-z0-9.-]+$/.test(site));
  const framing = path.startsWith("/admin") ? "'none'" : ["'self'", ...ancestors].join(" ");
  const challenge = turnstile ? ` ${turnstileOrigin}` : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${challenge}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.razorpay.com",
    `frame-src https://api.razorpay.com https://checkout.razorpay.com${challenge}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${framing}`,
    ...(dev ? [] : ["upgrade-insecure-requests"])
  ].join("; ");
}
