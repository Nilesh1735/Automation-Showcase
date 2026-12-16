"use client";

import { startTransition, useActionState, useState } from "react";
import { type TurnstileConfig, useTurnstile } from "@/components/Turnstile";
import { signInAction } from "../actions";

export function LoginForm({ turnstile: turnstileConfig = null }: { turnstile?: TurnstileConfig }) {
  const [state, action, pending] = useActionState(signInAction, { error: "" });
  const [checking, setChecking] = useState(false);
  const turnstile = useTurnstile(turnstileConfig, "sign_in");
  return (
    <form
      method="post"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setChecking(true);
        const token = await turnstile.getToken();
        setChecking(false);
        if (token !== undefined) data.set("cf-turnstile-response", token);
        startTransition(() => action(data));
        turnstile.reset();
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
          maxLength={254}
        />
      </div>
      <div>
        <label htmlFor="password" className="label">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete="current-password"
          required
          maxLength={200}
        />
      </div>
      {turnstile.enabled && <div ref={turnstile.box} />}
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn btn-ink w-full" disabled={pending || checking}>
        {pending || checking ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
