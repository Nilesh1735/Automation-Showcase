import type { MetadataRoute } from "next";
import { privateHubPaths } from "@/lib/showcase";
import { siteUrl } from "@/lib/site";

// Built once at build time: the site is a static export for Cloudflare Pages.
export const dynamic = "force-static";

// Everything public is open to every crawler, AI crawlers included. Sample admins, the API and unlisted sample builds stay out.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/showcase/*/admin", "/api/", ...privateHubPaths()]
    },
    sitemap: `${siteUrl}/sitemap.xml`
  };
}
