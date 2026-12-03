import type { MetadataRoute } from "next";
import { hubName, hubShortName } from "@/lib/studio";

// Built once at build time: the site is a static export for Cloudflare Pages.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: hubName,
    short_name: hubShortName,
    description: "AI assistants, CRMs and workflow automation built by AgentNine Studio, ready to try live.",
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#17181a",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" }
    ]
  };
}
