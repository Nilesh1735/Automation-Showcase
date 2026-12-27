import "server-only";
import type { StaticImageData } from "next/image";
import lumanguideShot from "@/assets/work/lumanguide-home-v2.webp";
import omnicrewShot from "@/assets/work/omnicrew-home-v2.webp";
import assistantShot from "@/assets/work/sample-assistant-v1.webp";
import crmShot from "@/assets/work/sample-crm-v1.webp";
import syncShot from "@/assets/work/sample-syncnine-v1.webp";
import workflowShot from "@/assets/work/sample-workflow-v1.webp";
import tablenineShot from "@/assets/work/tablenine-menu-v1.webp";
import { type SampleSlug, sampleBuilds } from "@/lib/sample-builds";

/**
 * Every build in the Automation Showcase, in one place.
 *
 * Only entries with `public: true` appear on the hub, in the sitemap, llms.txt, structured data and links. A
 * non-public sample build still works at its unlisted address (noindex, nofollow, and disallowed in robots.txt),
 * so it can be sent privately. robots.txt is public, so give a non-public entry a slug that doesn't name anyone.
 * To make one public, change its `public` to true and give its page a date in lib/page-dates.ts.
 *
 * To add a build: add one object to `showcaseEntries` below with its section, label, a one-line description taken
 * from the tool itself, its live address, and a screenshot in assets/work/ (1600x1000 webp, top of the home page).
 * Order matters: within a section, entries show in the order they appear here, so put the strongest first.
 *
 * Category pages switch on by themselves: once a section has more than `sectionPageAfter` public entries, it gets
 * its own page (/ai-assistants, /crm, /workflow-automation), the home page shows its first entries with a
 * "See all" button when there are more, and the header, footer and sitemap link to the page. Nothing else to edit.
 *
 * This module is server-only: names and addresses of non-public entries never reach the browser on public pages.
 */

/** A section gets its own page once it has more public entries than this. 0 gives every listed section a page. */
export const sectionPageAfter = 0;

/** How many cards a section shows on the home page before its "See all" button. */
export const homeCardsPerSection = 3;

export type ShowcaseSectionId = "ai-assistants" | "crm" | "workflow-automation";
export type ShowcaseLabel = "Our own site" | "Client site" | "Sample build";

export type ShowcaseEntry = {
  /** For sample builds, its address in this hub (/showcase/<slug>); an id for outside tools. */
  slug: string;
  name: string;
  section: ShowcaseSectionId;
  label: ShowcaseLabel;
  /** One line, from the tool itself. */
  description: string;
  /** A screenshot of the tool, shown whole in a browser frame. */
  screenshot: { src: StaticImageData; alt: string } | null;
  /** Where "Try it live" goes. Empty until the address is known; an entry without one is never listed. */
  liveUrl: string;
  /** Text in the screenshot's browser bar: the address for our own domains, the name for tools on free hosting. */
  addressBar?: string;
  /** "site": an outside tool, opened in a new tab. "sample-build": runs in this hub at /showcase/<slug>. */
  kind: "site" | "sample-build";
  /** True when a visitor can't try it without an account: the card adds "Sign-in needed. Ask us on WhatsApp for access." */
  needsSignIn?: boolean;
  /** What a visitor can do on it right now, for the builds table. Only what the card and the tool itself show. */
  tryLive: string;
  /** What it's built with, as the Studio states it (Studio PRODUCT.md) or as this site runs it. */
  builtWith: string;
  /** Built by Nilesh Raj (Studio PRODUCT.md): structured data names him as a creator too. */
  builtByFounder?: boolean;
  public: boolean;
};

export type ShowcaseSection = {
  id: ShowcaseSectionId;
  title: string;
  /** Lower-case name for the home page's lead line ("AI assistants, CRMs and workflow automation"). */
  phrase: string;
  /** The opening line of the section's own page. */
  pageLead: string;
  /** Shown under the heading when the section has sample builds that run in this hub. */
  intro: string;
  /** Text of the home page's "See all" button. */
  seeAll: string;
};

export const showcaseSections: ShowcaseSection[] = [
  {
    id: "ai-assistants",
    title: "AI assistants",
    phrase: "AI assistants",
    pageLead:
      "Assistants built by AgentNine Studio that answer from approved information and hand the chat to a person. Open any of them and try it live.",
    intro: "Ask the sample assistant about opening hours or booking a visit, or ask for a person. Everything stays in your browser.",
    seeAll: "See all AI assistants"
  },
  {
    id: "crm",
    title: "CRM and lead follow-up",
    phrase: "CRMs",
    pageLead: "CRMs and lead follow-up built by AgentNine Studio. Open any of them and try it live.",
    intro:
      "Move a lead along the board, or answer WhatsApp, Instagram and Facebook chats from one inbox. Everything stays in your browser.",
    seeAll: "See all CRM builds"
  },
  {
    id: "workflow-automation",
    title: "Workflow automation",
    phrase: "workflow automation",
    pageLead: "Workflows built by AgentNine Studio that run on their own. Open any of them and try it live.",
    intro: "Send a sample enquiry and watch each step run. Everything stays in your browser.",
    seeAll: "See all workflow automation"
  }
];

const sampleShots: Record<SampleSlug, { src: StaticImageData; alt: string }> = {
  assistant: { src: assistantShot, alt: "Service chat assistant with a chat about booking a visit and quick-reply buttons" },
  crm: { src: crmShot, alt: "Lead pipeline board with columns from New to Won beside the follow-ups that are due" },
  syncnine: {
    src: syncShot,
    alt: "SyncNine with its Leads, WhatsApp and Instagram menus beside an open WhatsApp chat"
  },
  workflow: { src: workflowShot, alt: "Enquiry workflow with an enquiry form beside a step-by-step run log" }
};

export const showcaseEntries: ShowcaseEntry[] = [
  {
    slug: "lumanguide",
    name: "LumanGuide",
    section: "ai-assistants",
    label: "Our own site",
    description: "Ask questions of your own PDFs and text files, with the source named in every answer.",
    screenshot: {
      src: lumanguideShot,
      alt: "LumanGuide home page with the headline Onboarding answers, grounded in your own docs, beside its log-in panel"
    },
    liveUrl: "https://lumanguide-app.streamlit.app/",
    addressBar: "LumanGuide",
    kind: "site",
    // It opens on a log-in panel with no guest mode (checked 3 December 2026).
    needsSignIn: true,
    tryLive: "Sign-in needed. Ask us on WhatsApp for access.",
    builtWith: "Streamlit",
    builtByFounder: true,
    public: true
  },
  {
    slug: "omnicrew-ai",
    name: "OmniCrew AI",
    section: "workflow-automation",
    label: "Our own site",
    description: "A multi-agent system for automating web research and lead discovery.",
    screenshot: {
      src: omnicrewShot,
      alt: "OmniCrew AI home page with the headline Ask for data in plain English, above a live run of its agent pipeline"
    },
    liveUrl: "https://omnicrew-ai.vercel.app/",
    addressBar: "OmniCrew AI",
    kind: "site",
    tryLive: "Ask for data in plain English and watch its agent pipeline run.",
    builtWith: "CrewAI, FastAPI and React",
    builtByFounder: true,
    public: true
  },
  {
    slug: "tablenine",
    name: "TableNine",
    section: "workflow-automation",
    label: "Our own site",
    description:
      "QR ordering, billing and stock in one system for restaurants, cafes and hotels. Guests order from a table or their room, and staff settle bills and track stock.",
    screenshot: {
      src: tablenineShot,
      alt: "TableNine menu for Table 1 with a first visit offer, dish pictures and two items in the order"
    },
    liveUrl: "https://tablenine.automation.agentninestudio.com/",
    addressBar: "TableNine",
    kind: "site",
    tryLive: "Scan a table's or a room's code with your phone and order from the menu.",
    builtWith: "Next.js, Supabase and Cloudflare",
    public: true
  },
  ...sampleBuilds.map(
    (sample): ShowcaseEntry => ({
      slug: sample.slug,
      name: sample.name,
      section: sample.section,
      label: "Sample build",
      description: sample.description,
      screenshot: sampleShots[sample.slug],
      liveUrl: `/showcase/${sample.slug}`,
      addressBar: sample.name,
      kind: "sample-build",
      tryLive: sample.tryLive,
      builtWith: "Next.js and React, running in your browser",
      public: true
    })
  )
];

/* ---------- Rules. Pure functions of an entry list, so the unit tests can check them with fixtures. ---------- */

/** Where a card, llms.txt and structured data send visitors: the sample's page in this hub, or the tool itself. */
export function entryHref(entry: ShowcaseEntry) {
  return entry.kind === "site" ? entry.liveUrl : `/showcase/${entry.slug}`;
}

/** An entry is listed only when it is public and has somewhere to go. */
export function isListed(entry: ShowcaseEntry) {
  return entry.public && Boolean(entry.liveUrl) && Boolean(entry.description);
}

export function listedEntriesFrom(entries: ShowcaseEntry[]) {
  return entries.filter(isListed);
}

/**
 * Sections that have at least one public entry; empty sections are left out.
 * `entries` is every public entry; `homeEntries` is what the home page shows; `href` is the section's page, or its
 * place on the home page until it has one.
 */
export function visibleSectionsFrom(entries: ShowcaseEntry[], pageAfter = sectionPageAfter) {
  const listed = listedEntriesFrom(entries);
  return showcaseSections
    .map((section) => {
      const sectionEntries = listed.filter((entry) => entry.section === section.id);
      const hasPage = sectionEntries.length > pageAfter;
      return {
        ...section,
        entries: sectionEntries,
        hasPage,
        homeEntries: sectionEntries.slice(0, homeCardsPerSection),
        hasSamples: sectionEntries.some((entry) => entry.kind === "sample-build"),
        href: hasPage ? `/${section.id}` : `/#${section.id}`
      };
    })
    .filter((section) => section.entries.length > 0);
}

/** Sample build pages that must stay unlisted: noindex, out of the sitemap, and disallowed in robots.txt. */
export function privateHubPathsFrom(entries: ShowcaseEntry[]) {
  return entries.filter((entry) => entry.kind === "sample-build" && !isListed(entry)).map((entry) => `/showcase/${entry.slug}`);
}

/** "AI assistants, CRMs and workflow automation": the visible sections, for the lead line and descriptions. */
export function sectionsPhraseFrom(sections: { phrase: string }[]) {
  const words = sections.map((section) => section.phrase);
  if (words.length <= 1) return words[0] ?? "Automation";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/* ---------- The site's data, through the rules above. ---------- */

export function publicEntries() {
  return listedEntriesFrom(showcaseEntries);
}

export function publicSections() {
  return visibleSectionsFrom(showcaseEntries);
}

export type PublicSection = ReturnType<typeof publicSections>[number];

/** The section's data when it has its own page, otherwise null (its page then returns a 404). */
export function sectionWithPage(id: ShowcaseSectionId) {
  return publicSections().find((section) => section.id === id && section.hasPage) ?? null;
}

/** Entries with their own page in this hub (/showcase/<slug>): the sample builds, public or not. */
export function hubPageEntries() {
  return showcaseEntries.filter((entry) => entry.kind === "sample-build");
}

export function getHubPageEntry(slug: string) {
  return hubPageEntries().find((entry) => entry.slug === slug) ?? null;
}

export function privateHubPaths() {
  return privateHubPathsFrom(showcaseEntries);
}

/** The visible sections as one phrase, capitalised for the start of a line. */
export function sectionsPhrase() {
  const phrase = sectionsPhraseFrom(publicSections());
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}
