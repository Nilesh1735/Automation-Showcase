"use client";

import "./globals.css";

// Replaces the root layout if it fails, so it renders its own document.
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body>
        <title>Something went wrong | AgentNine Studio</title>
        <main id="main" className="anc anc-chrome anc-status-page">
          <div className="anc-wrap" role="alert">
            <h1>This page didn&apos;t load.</h1>
            <p>Try again. If it keeps happening, message us on WhatsApp.</p>
            <div className="anc-hero-actions">
              <button type="button" className="anc-button" onClick={() => retry()}>
                Try again
              </button>
              <a className="anc-button anc-button-ghost" href="/">
                Go to the home page
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
