import type { Metadata } from "next";
import { hubName } from "@/lib/studio";

/**
 * Public origin of the hub, used for canonical URLs, Open Graph, robots.txt, the sitemap, llms.txt and structured
 * data. Set NEXT_PUBLIC_SITE_URL on every deployment (lib/env.ts makes it required on the Cloudflare production branch). When it
 * is missing, production builds fall back to the planned domain, so canonical links never point at localhost.
 */
export const productionOrigin = "https://automation.agentninestudio.com";
const fallbackOrigin = process.env.NODE_ENV === "production" ? productionOrigin : "http://localhost:3003";
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || fallbackOrigin).replace(/\/+$/, "");

/** When the showcase content last changed: the sitemap's lastmod. Update it whenever entries change. */
export const siteUpdated = "2026-12-03";

export const siteName = hubName;

const shareImage = { url: "/opengraph-image", width: 1200, height: 630, alt: "AgentNine Studio Automation Showcase" };

/** Full Open Graph and Twitter details for a page, so the share image and site name are never dropped. */
export function shareMetadata(
  title: string,
  description: string,
  path: string,
  image: { url: string; alt: string } = shareImage
): Pick<Metadata, "openGraph" | "twitter"> {
  const images = [{ url: image.url, width: 1200, height: 630, alt: image.alt }];
  return {
    openGraph: { type: "website", siteName, locale: "en_IN", title, description, url: path, images },
    twitter: { card: "summary_large_image", title, description, images: [image.url] }
  };
}

export function absoluteUrl(path: string) {
  return /^https?:\/\//.test(path) ? path : `${siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
