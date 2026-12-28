import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { workspaceClient } from "@/lib/db/server";
import { readPasswordLink } from "@/lib/sign-in";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "Choose your password", robots: { index: false }, referrer: "no-referrer" };

/** Where a one-time link leads. Opening it changes nothing, so a chat app's link preview can't use it up. */
export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ key?: string | string[] }> }) {
  const { key } = await searchParams;
  const value = typeof key === "string" ? key : "";
  const link = await readPasswordLink(value);
  const { data: person } = link
    ? await workspaceClient(link.database).rpc("read_link", { link: link.id })
    : { data: null };
  return (
    <main className="anc anc-signin-page">
      <div className="anc-signin">
        <div className="anc-signin-card">
          <Brand />
          <h1 style={{ marginTop: 24 }}>{person ? "Choose your password" : "This link has ended"}</h1>
          {person ? (
            <>
              <p>
                Hello {person.name}. You&apos;ll sign in with {person.email} and this password.
              </p>
              <PasswordForm value={value} email={person.email} />
            </>
          ) : (
            <p>It works once, for two days. Ask whoever sent it for a new one, or sign in if you have a password.</p>
          )}
          {!person && (
            <a className="anc-button" href="/login" style={{ marginTop: 16 }}>
              Sign in
            </a>
          )}
        </div>
      </div>
    </main>
  );
}
