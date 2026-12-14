"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { changePasswordAction, type FormState } from "@/app/admin/actions";

const initial: FormState = { error: "" };

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, initial);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.done) form.current?.reset();
  }, [state]);

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-4 space-y-4"
    >
      <div>
        <label htmlFor="current" className="label">
          Current password
        </label>
        <input
          id="current"
          name="current"
          type="password"
          className="field"
          required
          maxLength={200}
          autoComplete="current-password"
        />
      </div>
      <div>
        <label htmlFor="password" className="label">
          New password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          required
          minLength={10}
          maxLength={200}
          autoComplete="new-password"
        />
        <p className="mt-1 text-xs text-muted">At least 10 characters.</p>
      </div>
      <div>
        <label htmlFor="repeat" className="label">
          Repeat the new password
        </label>
        <input
          id="repeat"
          name="repeat"
          type="password"
          className="field"
          required
          minLength={10}
          maxLength={200}
          autoComplete="new-password"
        />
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
      <button type="submit" className="btn btn-ink w-full sm:w-auto" disabled={pending}>
        {pending ? "Saving..." : "Change password"}
      </button>
    </form>
  );
}
