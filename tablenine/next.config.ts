import path from "node:path";
import type { NextConfig } from "next";

/**
 * FRAME_ANCESTORS lists sites allowed to show TableNine in a frame (the Automation Showcase), read at build time.
 * Without it, no site may. The Content-Security-Policy itself is set per request in proxy.ts (src/lib/csp.ts).
 */
function frameAncestors() {
  return (process.env.FRAME_ANCESTORS ?? "")
    .split(/\s+/)
    .filter((site) => /^https:\/\/[a-z0-9.-]+$/.test(site))
    .join(" ");
}

/**
 * A frame rule for the files the proxy skips (see the matcher in proxy.ts). Only those: on Cloudflare Workers a
 * Content-Security-Policy set here replaces the full policy the proxy sets on pages.
 */
function frameHeaders() {
  const ancestors = frameAncestors();
  return ancestors
    ? [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${ancestors}` }]
    : [{ key: "X-Frame-Options", value: "DENY" }];
}

const nextConfig: NextConfig = {
  // Cache Components stays off: on Cloudflare Workers its prerender timing hangs every request (Next 16.5).
  poweredByHeader: false,
  env: { TABLENINE_FRAME_ANCESTORS: frameAncestors() },
  // A real order is under 10 KB; the 1 MB default let one request cost a lot of parsing before any check.
  experimental: { serverActions: { bodySizeLimit: "64kb" } },
  headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)"
          }
        ]
      },
      {
        source: "/:file(favicon\\.ico|icon\\.svg|apple-icon\\.png)",
        headers: frameHeaders()
      },
      {
        source: "/menu/:file([^/]+\\.svg)",
        headers: frameHeaders()
      },
      {
        // The staff portal is never shown in a frame, even on the sites allowed to frame the diner pages.
        source: "/admin/:path*",
        headers: [{ key: "X-Frame-Options", value: "DENY" }]
      }
    ];
  },
  turbopack: {
    // TableNine also lives inside the Automation Showcase repo; this keeps its own folder as the root there.
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css"
      }
    }
  }
};

export default nextConfig;
