import type { Metadata, Viewport } from "next";
import { schibstedGrotesk } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SyncNine Console", template: "%s | SyncNine Console" },
  description: "SyncNine clients, subscriptions and payments.",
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
