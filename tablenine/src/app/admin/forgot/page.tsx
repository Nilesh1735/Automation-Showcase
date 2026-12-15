import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { ForgotForm } from "./ForgotForm";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPage({ searchParams }: PageProps<"/admin/forgot">) {
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-4">
      <div className="w-full max-w-sm">
        <Logo className="mx-auto" />
        <div className="card mt-6 p-6 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">Reset your password</h1>
          <p className="mt-1 text-sm text-muted">
            Enter your staff email. We&apos;ll send a link to set a new password.
          </p>
          <Suspense>
            <Reason searchParams={searchParams} />
          </Suspense>
          <ForgotForm />
          <p className="mt-2 text-center text-sm">
            <Link href="/admin/login" className="inline-flex min-h-11 items-center text-muted underline hover:text-ink">
              Back to sign-in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}

async function Reason({ searchParams }: { searchParams: PageProps<"/admin/forgot">["searchParams"] }) {
  const { reason } = await searchParams;
  if (reason !== "expired") return null;
  return (
    <p className="mt-4 rounded-xl bg-nonveg/5 px-3 py-2 text-sm text-nonveg" role="alert">
      That link has expired or was opened in another browser. Ask for a new one and open it on this phone or computer.
    </p>
  );
}
