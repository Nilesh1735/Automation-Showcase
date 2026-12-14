"use client";

import "./globals.css";
import { Logo } from "@/components/Logo";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body className="min-h-full antialiased">
        <title>Something went wrong | TableNine</title>
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
          <Logo />
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Something went wrong on our side</h1>
            <p className="text-base leading-relaxed text-muted">
              Please try again. If it keeps happening, ask the staff and they will take your order.
            </p>
          </div>
          <button type="button" onClick={() => retry()} className="btn btn-ink w-fit">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
