import "server-only";
import { comparisonPages } from "@/lib/comparison-pages";
import { hubPageEntries, isListed, publicSections } from "@/lib/showcase";

/**
 * The date each public page's own content last changed (from `git log` of its source and its showcase data), used
 * as the sitemap's lastmod and a comparison page's "Updated" date. Change a page's date only when its content changes.
 */
export const pageDates: Record<string, string> = {
  "/": "2026-12-27",
  "/ai-assistants": "2026-12-03",
  "/crm": "2026-12-27",
  "/crm/existing-or-custom-crm": "2026-12-03",
  "/workflow-automation": "2026-12-03",
  "/showcase/assistant": "2026-12-03",
  "/showcase/crm": "2026-12-03",
  "/showcase/syncnine": "2026-12-27",
  "/showcase/workflow": "2026-12-03"
};

/** Every public page, in sitemap order. Section pages appear once they switch on (sectionPageAfter in lib/showcase.ts). */
export function sitemapPaths() {
  return [
    "/",
    ...publicSections()
      .filter((section) => section.hasPage)
      .map((section) => `/${section.id}`),
    ...comparisonPages.map((page) => page.path),
    ...hubPageEntries()
      .filter(isListed)
      .map((entry) => `/showcase/${entry.slug}`)
  ];
}

export function pageUpdated(path: string) {
  const date = pageDates[path];
  if (!date) throw new Error(`No last-changed date for ${path}; add one to lib/page-dates.ts`);
  return date;
}
