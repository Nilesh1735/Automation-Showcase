import type { MetadataRoute } from "next";
import { hubPageEntries, isListed, publicSections } from "@/lib/showcase";
import { siteUpdated, siteUrl } from "@/lib/site";

// Built once at build time: the site is a static export for Cloudflare Pages.
export const dynamic = "force-static";

// Public pages only. Unlisted sample builds keep working at their address but never appear here.
// Section pages appear once they switch on (see sectionPageAfter in lib/showcase.ts).
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${siteUrl}/`, lastModified: siteUpdated, changeFrequency: "monthly", priority: 1 },
    ...publicSections()
      .filter((section) => section.hasPage)
      .map((section) => ({
        url: `${siteUrl}/${section.id}`,
        lastModified: siteUpdated,
        changeFrequency: "monthly" as const,
        priority: 0.9
      })),
    ...hubPageEntries()
      .filter(isListed)
      .map((entry) => ({
        url: `${siteUrl}/showcase/${entry.slug}`,
        lastModified: siteUpdated,
        changeFrequency: "monthly" as const,
        priority: 0.8
      }))
  ];
}
