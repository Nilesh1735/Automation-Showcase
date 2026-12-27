"use client";

/** A page that couldn't load, inside the frame, so the menu still works. */
export default function PageError({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="anc-social-view">
      <div className="anc-social-head">
        <div>
          <h1>This page didn&apos;t load.</h1>
          <p>Nothing you did caused it, and nothing was lost. Try again in a moment.</p>
        </div>
      </div>
      <p>
        <button type="button" className="anc-button anc-button-small" onClick={() => retry()}>
          Try again
        </button>
      </p>
    </div>
  );
}
