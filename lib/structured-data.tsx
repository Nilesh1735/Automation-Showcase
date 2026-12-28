import "server-only";
import type { ComparisonPage } from "@/lib/comparison-pages";
import { pageUpdated } from "@/lib/page-dates";
import { entryHref, type ShowcaseEntry } from "@/lib/showcase";
import { absoluteUrl, siteName, siteUrl } from "@/lib/site";
import { studioCity, studioCountryCode, studioName, studioRegion, studioUrl } from "@/lib/studio";
import { studioTeam } from "@/lib/studio-team";

/**
 * JSON-LD for search engines and AI answer engines, as in the Websites Showcase. It restates only what the page
 * shows: the Studio, the hub, the public builds and the breadcrumb. No ratings, reviews, prices or offers.
 * The Studio and its people keep the main site's @ids, so both sites describe the same organisation and team.
 */

const organizationId = `${studioUrl}/#organization`;
const websiteId = `${siteUrl}/#website`;

type TeamMember = (typeof studioTeam)[number];

const personId = (person: TeamMember) => `${studioUrl}/about#${person.name.toLowerCase().replaceAll(" ", "-")}`;
const founder = studioTeam[0];

function person(member: TeamMember) {
  return {
    "@type": "Person",
    "@id": personId(member),
    name: member.name,
    jobTitle: member.role,
    description: member.bio,
    url: member.portfolioUrl,
    worksFor: { "@id": organizationId },
    sameAs: member.profiles.filter((profile) => profile.label !== "Portfolio").map((profile) => profile.href)
  };
}

const organization = {
  "@type": "Organization",
  "@id": organizationId,
  name: studioName,
  url: studioUrl,
  logo: absoluteUrl("/agentnine-studio-mark-tile.svg"),
  description: "Builds AI assistants, CRM and lead follow-up, and workflow automation.",
  founder: { "@id": personId(founder) },
  employee: studioTeam.map((member) => ({ "@id": personId(member) })),
  address: {
    "@type": "PostalAddress",
    addressLocality: studioCity,
    addressRegion: studioRegion,
    addressCountry: studioCountryCode
  },
  areaServed: "Worldwide"
};

const website = {
  "@type": "WebSite",
  "@id": websiteId,
  name: siteName,
  url: `${siteUrl}/`,
  inLanguage: "en-IN",
  publisher: { "@id": organizationId }
};

/** The Studio, its team and the hub: on every public page. */
export const siteGraph = [organization, website, ...studioTeam.map(person)];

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
        creator: entry.builtByFounder ? [{ "@id": organizationId }, { "@id": personId(founder) }] : { "@id": organizationId },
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

export function comparisonGraph(page: ComparisonPage) {
  return [
    {
      "@type": "WebPage",
      "@id": absoluteUrl(page.path),
      url: absoluteUrl(page.path),
      name: page.title,
      description: page.metaDescription,
      dateModified: pageUpdated(page.path),
      inLanguage: "en-IN",
      author: { "@id": personId(founder) },
      publisher: { "@id": organizationId },
      isPartOf: { "@id": websiteId }
    },
    {
      "@type": "FAQPage",
      mainEntity: page.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer }
      }))
    }
  ];
}

export function JsonLd({ graph }: { graph: object[] }) {
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own data file, with "<" escaped.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
