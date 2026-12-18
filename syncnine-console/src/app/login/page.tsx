import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return (
    <main className="anc anc-signin-page">
      <div className="anc-signin">
        <div className="anc-signin-card">
          <Brand />
          <h1 style={{ marginTop: 24 }}>Sign in</h1>
          <p>For your team. Ask the owner to add you if you don&apos;t have an account.</p>
          {reason === "not-staff" && (
            <p className="anc-signin-error" role="alert" style={{ marginTop: 16 }}>
              This account isn&apos;t on the team list. Ask the owner to add you.
            </p>
          )}
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
