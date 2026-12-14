"use client";

import { startTransition, useActionState, useState } from "react";
import { type FormState, recordOfferAction } from "@/app/admin/actions";

const initial: FormState = { error: "" };

export function OfferForm({ optedIn }: { optedIn: number }) {
  const [state, action, pending] = useActionState(recordOfferAction, initial);
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-4 space-y-3"
    >
      <div>
        <label htmlFor="message" className="label">
          Offer message
        </label>
        <textarea
          id="message"
          name="message"
          rows={4}
          maxLength={500}
          required
          className="field py-2.5"
          placeholder="Write the offer as your guests should read it"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p className="mt-1 text-right text-xs text-muted">{text.length} / 500</p>
      </div>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      {state.done && (
        <p className="text-sm text-veg" role="status">
          {state.done}
        </p>
      )}
      <button
        type="submit"
        className="btn btn-ink w-full sm:w-auto"
        disabled={pending || optedIn === 0}
        aria-describedby={optedIn === 0 ? "offer-hint" : undefined}
      >
        {pending ? "Saving..." : "Save the offer"}
      </button>
      {optedIn === 0 && (
        <p id="offer-hint" className="text-sm text-muted">
          No guest has said yes to offers yet, so there is nobody to show this to.
        </p>
      )}
    </form>
  );
}
