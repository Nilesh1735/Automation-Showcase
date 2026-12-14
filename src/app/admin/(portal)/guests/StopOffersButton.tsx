"use client";

import { useState, useTransition } from "react";
import { stopOffersAction } from "@/app/admin/actions";

export function StopOffersButton({ guestId, label }: { guestId: string; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function stop() {
    setError("");
    start(async () => {
      const result = await stopOffersAction(guestId);
      if (result.error) setError(result.error);
      setConfirming(false);
    });
  }

  if (!confirming) {
    return (
      <div>
        <button
          type="button"
          className="btn btn-ghost btn-small min-h-11"
          onClick={() => setConfirming(true)}
          aria-label={`Stop offers for ${label}`}
        >
          Stop offers
        </button>
        {error && (
          <p className="mt-1 text-xs text-nonveg" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted">Stop offers for this guest?</span>
      <button type="button" className="btn btn-ink btn-small min-h-11" onClick={stop} disabled={pending}>
        {pending ? "Stopping..." : "Yes, stop"}
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-small min-h-11"
        onClick={() => setConfirming(false)}
        disabled={pending}
      >
        Keep
      </button>
    </div>
  );
}
