/**
 * AgentNine Studio facts shared by every page. Safe for browser code: nothing here is private.
 * AgentNine (agentnine.pro) is a separate product. Owner, 28 December 2026: products are "From AgentNine Studio", never
 * "from the team behind AgentNine".
 */

export const studioName = "AgentNine Studio";
export const studioUrl = "https://agentninestudio.com";
export const studioProcessUrl = `${studioUrl}/offers#process`;
export const studioTermsUrl = `${studioUrl}/terms`;
export const studioPrivacyUrl = `${studioUrl}/privacy`;
export const studioAboutUrl = `${studioUrl}/about`;
export const studioFeesUrl = `${studioUrl}/offers`;
/** The Studio's page for the service this showcase belongs to. */
export const automationServiceUrl = `${studioUrl}/services/ai-crm-automation`;

/** Owner, 3 December 2026: the city is for structured data only, never the hero or footer. On 6 December 2026 the owner dropped "based in Varanasi" from llms.txt. */
export const studioCity = "Varanasi";
export const studioRegion = "Uttar Pradesh";
export const studioCountryCode = "IN";
export const studioLocationLine = "AgentNine Studio works with clients across India and abroad.";

export const hubName = "AgentNine Studio Automation Showcase";
export const hubShortName = "Automation Showcase";

/** The other showcase: websites, stores and portfolios (Nilesh1735/ECOM, apps/web). */
export const websitesShowcaseUrl = "https://websites.agentninestudio.com";

export const whatsAppNumber = "918887522416";

export type StudioService = {
  name: string;
  short: string;
  summary: string;
  /** Where the service's links go. The current service (this hub) links to "/". */
  href: string;
  /** True for the service this hub belongs to. */
  current: boolean;
  /** Text of the link on the "also builds" cards. */
  linkText: string;
};

/** AgentNine Studio's five service areas, as named on agentninestudio.com/services. */
export const studioServices: StudioService[] = [
  {
    name: "Websites and online stores",
    short: "Websites & stores",
    summary:
      "Business and founder websites, landing pages built for enquiries, and online stores with catalogues, checkout and order tracking.",
    href: websitesShowcaseUrl,
    current: false,
    linkText: "Try the websites"
  },
  {
    name: "AI, CRM and workflow automation",
    short: "AI & automation",
    summary: "Website and WhatsApp assistants that answer from your own documents and hand over to your team, plus CRM and lead follow-up.",
    href: "/",
    current: true,
    linkText: ""
  },
  {
    name: "Apps and business software",
    short: "Apps & software",
    summary: "Product planning and interface design, then the build: web apps, SaaS, dashboards and internal tools.",
    href: `${studioUrl}/services/apps-and-business-software`,
    current: false,
    linkText: "See the service"
  },
  {
    name: "Search and website care",
    short: "Search & care",
    summary: "Site structure and technical SEO, pages written to be found in search and AI answers, and updates after launch.",
    href: `${studioUrl}/services/search-and-website-care`,
    current: false,
    linkText: "See the service"
  },
  {
    name: "Advertising and campaign management",
    short: "Campaigns",
    summary: "Meta and Google campaigns, Amazon and Flipkart marketplace ads, and ChatGPT ads where your account is eligible.",
    href: `${studioUrl}/services/advertising-campaigns`,
    current: false,
    linkText: "See the service"
  }
];

function whatsAppUrl(message: string) {
  return `https://wa.me/${whatsAppNumber}?text=${encodeURIComponent(message)}`;
}

/** WhatsApp link to the Studio. Pass a build's name to ask about something like it. */
export function studioWhatsAppUrl(likeBuild?: string) {
  return whatsAppUrl(
    likeBuild
      ? `Hi AgentNine Studio, I'd like something like ${likeBuild} for my business.`
      : "Hi AgentNine Studio, I'd like to discuss automating part of my business."
  );
}

/** WhatsApp link for asking for access to a build that needs a sign-in. */
export function accessWhatsAppUrl(buildName: string) {
  return whatsAppUrl(`Hi AgentNine Studio, please send me access to ${buildName}.`);
}
