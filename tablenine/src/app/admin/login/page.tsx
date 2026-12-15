import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Staff sign-in" };

export default function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-4">
      <div className="w-full max-w-sm">
        <Logo className="mx-auto" />
        <div className="card mt-6 p-6 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">Staff sign-in</h1>
          <p className="mt-1 text-sm text-muted">
            For the restaurant or cafe team. Guests order by scanning the QR code on their table or at the counter.
          </p>
          <Suspense>
            <Reason searchParams={searchParams} />
          </Suspense>
          <LoginForm />
          <p className="mt-2 text-center text-sm">
            <Link
              href="/admin/forgot"
              className="inline-flex min-h-11 items-center text-muted underline hover:text-ink"
            >
              Forgot password?
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}

async function Reason({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { reason } = await searchParams;
  if (reason !== "not-staff") return null;
  return (
    <p className="mt-4 rounded-xl bg-nonveg/5 px-3 py-2 text-sm text-nonveg" role="alert">
      This account isn&apos;t on the staff list. Ask the owner to add you.
    </p>
  );
}
