"use client";

import { startTransition, useActionState } from "react";
import { setNewPasswordAction } from "../actions";

export function ResetForm() {
  const [state, action, pending] = useActionState(setNewPasswordAction, { error: "" });
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-5 space-y-4"
    >
      <div>
        <label htmlFor="password" className="label">
          New password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={200}
        />
        <p className="mt-1 text-xs text-muted">At least 10 characters.</p>
      </div>
      <div>
        <label htmlFor="repeat" className="label">
          Type it again
        </label>
        <input
          id="repeat"
          name="repeat"
          type="password"
          className="field"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={200}
        />
      </div>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn btn-ink w-full" disabled={pending}>
        {pending ? "Saving…" : "Save and sign in"}
      </button>
    </form>
  );
}
