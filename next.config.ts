import path from "node:path";
import type { NextConfig } from "next";

/**
 * FRAME_ANCESTORS lists sites allowed to show TableNine in a frame (the Automation Showcase), read at build time.
 * Without it, no site may.
 */
function frameHeaders() {
  const ancestors = (process.env.FRAME_ANCESTORS ?? "")
    .split(/\s+/)
    .filter((site) => /^https:\/\/[a-z0-9.-]+$/.test(site));
  return ancestors.length > 0
    ? [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${ancestors.join(" ")}` }]
    : [{ key: "X-Frame-Options", value: "DENY" }];
}

const nextConfig: NextConfig = {
  // Cache Components stays off: on Cloudflare Workers its prerender timing hangs every request (Next 16.5).
  // No Content-Security-Policy yet: Razorpay Checkout needs scripts and frames from its own domains (see README).
  headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          ...frameHeaders(),
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()"
          }
        ]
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
