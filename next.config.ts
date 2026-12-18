import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components stays off: on Cloudflare Workers its prerender timing hangs requests (seen in TableNine, Next 16.5).
  poweredByHeader: false,
  // Forms carry text and the paths of files already uploaded to storage, so 4 MB is plenty (the proxy refuses more).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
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
