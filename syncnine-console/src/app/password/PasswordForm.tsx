"use client";

import { useActionState } from "react";
import { choosePasswordAction } from "@/app/actions/auth";

export function PasswordForm({ value, email }: { value: string; email: string }) {
  const [state, action, pending] = useActionState(choosePasswordAction, { error: "" });
  return (
    <form action={action} className="anc-signin-form">
      <input type="hidden" name="key" value={value} />
      {/* For password managers, so they save the password with its email. */}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <label htmlFor="password">New password (at least 10 characters)</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={200}
      />
      <label htmlFor="repeat">New password again</label>
      <input
        id="repeat"
        name="repeat"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={200}
      />
      {state.error && (
        <p className="anc-signin-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="anc-button" disabled={pending}>
        {pending ? "Saving" : "Save and sign in"}
      </button>
    </form>
  );
}
