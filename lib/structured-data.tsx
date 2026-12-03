import "server-only";
import { entryHref, type ShowcaseEntry } from "@/lib/showcase";
import { absoluteUrl, siteName, siteUrl } from "@/lib/site";
import { studioName, studioUrl } from "@/lib/studio";

/**
 * JSON-LD for search engines and AI answer engines, as in the Websites Showcase. It restates only what the page
 * shows: the Studio, the hub, the public builds and the breadcrumb. No ratings, reviews, prices or offers.
 */

const organizationId = `${studioUrl}/#organization`;

const organization = {
  "@type": "Organization",
  "@id": organizationId,
  name: studioName,
  url: studioUrl,
  logo: absoluteUrl("/agentnine-studio-mark-tile.svg"),
  description: "From the team behind AgentNine."
};

const website = {
  "@type": "WebSite",
  "@id": `${siteUrl}/#website`,
  name: siteName,
  url: `${siteUrl}/`,
  inLanguage: "en-IN",
  publisher: { "@id": organizationId }
};

export function entryList(name: string, entries: ShowcaseEntry[]) {
  return {
    "@type": "ItemList",
    name,
    numberOfItems: entries.length,
    itemListElement: entries.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "CreativeWork",
        name: entry.name,
        description: entry.description,
        url: absoluteUrl(entryHref(entry)),
        creator: { "@id": organizationId },
        genre: entry.label
      }
    }))
  };
}

export function breadcrumb(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path)
    }))
  };
}

/** The Studio and the hub, for the home page. */
export const siteGraph = [organization, website];

export function JsonLd({ graph }: { graph: object[] }) {
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own data file, with "<" escaped.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
