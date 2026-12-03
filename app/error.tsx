"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    // Only the digest: never log details that could include request data.
    console.error("Page error", error.digest ?? "");
  }, [error]);

  return (
    <main id="main" className="anc anc-chrome anc-status-page">
      <div className="anc-wrap" role="alert">
        <h1>This page didn&apos;t load.</h1>
        <p>Try again. If it keeps happening, the builds on the home page still work.</p>
        <div className="anc-hero-actions">
          <button type="button" className="anc-button" onClick={() => retry()}>
            Try again
          </button>
          <Link className="anc-button anc-button-ghost" href="/">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
