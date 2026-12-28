import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { schibstedGrotesk } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SyncNine", template: "%s | SyncNine" },
  description: "WhatsApp, Instagram and Facebook chats, comments, campaigns, auto-replies and posts in one place.",
  robots: { index: false, follow: false }
};

export const viewport: Viewport = { themeColor: "#17181a" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page is made per request, because its scripts carry that request's nonce (src/lib/csp.ts). A page made at
  // build time would have its scripts blocked.
  await connection();
  return (
    <html lang="en-IN" className={schibstedGrotesk.variable}>
      <body>{children}</body>
    </html>
  );
}
