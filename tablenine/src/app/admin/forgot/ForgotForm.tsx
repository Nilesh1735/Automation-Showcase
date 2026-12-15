"use client";

import { startTransition, useActionState } from "react";
import { forgotPasswordAction } from "../actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgotPasswordAction, { error: "" });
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
        <label htmlFor="email" className="label">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          className="field"
          autoComplete="username"
          required
          maxLength={200}
        />
      </div>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      {state.done && <output className="block text-sm text-veg">{state.done}</output>}
      <button type="submit" className="btn btn-ink w-full" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </button>
    </form>
  );
}
