"use client";

export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <main className="anc">
      <div className="anc-wrap anc-status-page">
        <h1>Something went wrong.</h1>
        <p>Nothing you did caused it. Try again, and if it keeps happening, check the Logs on the API setup page.</p>
        <p>
          <button type="button" className="anc-button anc-button-small" onClick={() => retry()}>
            Try again
          </button>
        </p>
      </div>
    </main>
  );
}
