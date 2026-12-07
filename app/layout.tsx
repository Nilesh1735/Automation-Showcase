import type { Metadata, Viewport } from "next";
import { Analytics } from "@/components/Analytics";
import { siteUrl } from "@/lib/site";
import { hubName } from "@/lib/studio";
import { schibstedGrotesk } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Automation Showcase | AgentNine Studio",
    template: "%s | AgentNine Studio"
  },
  applicationName: hubName,
  // Defaults for pages that don't set their own; no url here, so a page never claims the home page's address.
  openGraph: { type: "website", siteName: hubName, locale: "en_IN" },
  twitter: { card: "summary_large_image" },
  formatDetection: { telephone: false, email: false, address: false }
};

export const viewport: Viewport = {
  themeColor: "#17181a"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" className={schibstedGrotesk.variable} data-scroll-behavior="smooth">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
