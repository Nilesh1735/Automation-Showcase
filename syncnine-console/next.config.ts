import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components stays off: on Cloudflare Workers its prerender timing hangs requests (seen in TableNine, Next 16.5).
  poweredByHeader: false,
  // Forms carry a few short text fields, so 64 KB is plenty (the proxy refuses more).
  experimental: { serverActions: { bodySizeLimit: "64kb" } },
  headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
        ]
      }
    ];
  },
  turbopack: {
    // Keep this folder as the root even when other lockfiles sit higher up.
    root: path.join(__dirname)
  }
};

export default nextConfig;
