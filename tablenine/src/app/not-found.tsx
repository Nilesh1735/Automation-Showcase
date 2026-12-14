import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
      <Logo />
      <div className="flex flex-col gap-2">
        <p className="font-mono text-sm text-muted">404</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">This page isn't here</h1>
        <p className="text-base leading-relaxed text-muted">
          The link may be old or mistyped. If you scanned a QR code on a table, please ask the staff for a fresh one.
        </p>
      </div>
      <Link href="/" className="btn btn-ghost w-fit">
        Go to TableNine
      </Link>
    </main>
  );
}
