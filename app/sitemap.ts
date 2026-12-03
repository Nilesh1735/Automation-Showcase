import type { MetadataRoute } from "next";
import { pageUpdated, sitemapPaths } from "@/lib/page-dates";
import { siteUrl } from "@/lib/site";

// Built once at build time: the site is a static export for Cloudflare Pages.
export const dynamic = "force-static";

const priority = (path: string) => (path === "/" ? 1 : path.startsWith("/showcase/") ? 0.8 : 0.9);

// Public pages only, each with its own last-changed date. Unlisted sample builds keep working but never appear here.
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapPaths().map((path) => ({
    url: `${siteUrl}${path}`,
    lastModified: pageUpdated(path),
    changeFrequency: "monthly" as const,
    priority: priority(path)
  }));
}
