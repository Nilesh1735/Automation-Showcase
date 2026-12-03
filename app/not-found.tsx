import type { Metadata } from "next";
import Link from "next/link";
import { HubFooter, HubHeader } from "@/components/HubChrome";

// Next.js adds noindex to 404 responses itself.
export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <HubHeader />
      <main id="main" className="anc anc-chrome anc-status-page">
        <div className="anc-wrap">
          <h1>We couldn&apos;t find that page.</h1>
          <p>The link may be old or mistyped. Every build in the showcase is on the home page.</p>
          <div className="anc-hero-actions">
            <Link className="anc-button" href="/">
              See the builds
            </Link>
          </div>
        </div>
      </main>
      <HubFooter />
    </>
  );
}
