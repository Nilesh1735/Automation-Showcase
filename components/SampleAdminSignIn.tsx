"use client";

import { type FormEvent, useState } from "react";

const unavailable = "Sign-in isn't available right now. Ask us on WhatsApp.";

/**
 * The sample admin sign-in form. It only collects the details; a Cloudflare Pages Function checks them
 * (functions/api/sample-admin/sign-in.ts) and sets the session cookie. Nothing typed here is stored in the browser.
 */
export function SampleAdminSignIn({ slug, sampleName, whatsAppUrl }: { slug: string; sampleName: string; whatsAppUrl: string }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function signIn(details: FormData) {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/sample-admin/sign-in", {
        method: "POST",
        body: details,
        credentials: "same-origin"
      });
      const result = (await response.json().catch(() => null)) as { ok: boolean; next?: string; message?: string } | null;
      if (result?.ok && result.next?.startsWith("/showcase/")) {
        window.location.assign(result.next);
        return;
      }
      setMessage(result?.message ?? unavailable);
    } catch {
      setMessage(unavailable);
    }
    setPending(false);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void signIn(new FormData(event.currentTarget));
  }

  // `action` is for a sign-in pressed before the page was ready: React holds it until then, so the password never
  // goes into the address bar.
  return (
    <section className="anc-signin" aria-labelledby="signin-title">
      <div className="anc-signin-card">
        <h1 id="signin-title">Sign in to the {sampleName} sample admin</h1>
        <p>
          Sign in with the details we gave you. Don&apos;t have them?{" "}
          <a href={whatsAppUrl} target="_blank" rel="noopener noreferrer">
            Ask us on WhatsApp<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
          .
        </p>
        <form className="anc-signin-form" action={signIn} onSubmit={onSubmit}>
          <input type="hidden" name="slug" value={slug} />
          <label htmlFor="sample-admin-id">Admin ID</label>
          <input id="sample-admin-id" name="username" autoComplete="username" required />
          <label htmlFor="sample-admin-password">Password</label>
          <input id="sample-admin-password" name="password" type="password" autoComplete="current-password" required />
          {message && (
            <p className="anc-signin-error" role="alert">
              {message}
            </p>
          )}
          <button className="anc-button" type="submit" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </section>
  );
}
