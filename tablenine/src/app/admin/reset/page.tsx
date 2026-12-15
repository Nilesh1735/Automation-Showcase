import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { isFreshReset } from "@/lib/passwordReset";
import { staffClient } from "@/lib/supabase/server";
import { ResetForm } from "./ResetForm";

export const metadata: Metadata = { title: "Set a new password" };

/** Opened by the reset link (through /admin/reset/link), which signs the person in for this one step. */
export default async function ResetPage() {
  const supabase = await staffClient();
  const { data } = await supabase.auth.getClaims();
  const fresh = isFreshReset(data?.claims?.amr, Math.floor(Date.now() / 1000));
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-4">
      <div className="w-full max-w-sm">
        <Logo className="mx-auto" />
        <div className="card mt-6 p-6 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">Set a new password</h1>
          {fresh ? (
            <ResetForm />
          ) : (
            <>
              <p className="mt-4 rounded-xl bg-nonveg/5 px-3 py-2 text-sm text-nonveg" role="alert">
                This reset link has expired. Ask for a new one.
              </p>
              <p className="mt-2 text-center text-sm">
                <Link
                  href="/admin/forgot"
                  className="inline-flex min-h-11 items-center text-muted underline hover:text-ink"
                >
                  Send a new link
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
