import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { siteUrl } from "@/lib/site";
import { hubName } from "@/lib/studio";
import "./globals.css";

// AgentNine Studio uses Geist only. next/font self-hosts it, so no request goes to Google and nothing blocks the first paint.
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });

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
    <html lang="en-IN" className={geist.variable} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
