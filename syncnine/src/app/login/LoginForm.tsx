"use client";

import { useActionState } from "react";
import { signInAction } from "@/app/actions/auth";

export function LoginForm() {
  const [state, action, pending] = useActionState(signInAction, { error: "" });
  return (
    <form action={action} className="anc-signin-form">
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} />
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} />
      {state.error && (
        <p className="anc-signin-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="anc-button" disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
