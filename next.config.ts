import type { NextConfig } from "next";
import { assertEnv } from "./lib/env";

// Stops a Cloudflare production build with a clear message when NEXT_PUBLIC_SITE_URL is missing or malformed.
assertEnv(process.env);

// The hub is exported as static files for Cloudflare Pages, like the Websites Showcase. Security headers and
// redirects are written to out/_headers and out/_redirects after the build (scripts/write-cloudflare-files.mjs,
// from scripts/cloudflare-routes.mjs). The sample admin sign-in runs as Cloudflare Pages Functions (functions/).
const nextConfig: NextConfig = {
  output: "export",
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ["127.0.0.1"],
  // Every screenshot is already a small 1600x1000 webp, so the originals are served as they are.
  images: { unoptimized: true }
};

export default nextConfig;
