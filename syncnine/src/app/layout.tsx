import type { Metadata, Viewport } from "next";
import { schibstedGrotesk } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SyncNine", template: "%s | SyncNine" },
  description: "WhatsApp, Instagram and Facebook chats, comments, campaigns, auto-replies and posts in one place.",
  robots: { index: false, follow: false }
};

export const viewport: Viewport = { themeColor: "#17181a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={schibstedGrotesk.variable}>
      <body>{children}</body>
    </html>
  );
}
