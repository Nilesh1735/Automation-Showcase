import { ArrowRight, QrCode } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { isDemo } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

async function DemoLink() {
  let code: string | null = null;
  try {
    const { data } = await serviceClient()
      .from("dining_tables")
      .select("code")
      .eq("active", true)
      .order("position")
      .limit(1)
      .maybeSingle();
    code = data?.code ?? null;
  } catch {
    code = null;
  }
  if (!code) return null;
  return (
    <Link href={`/t/${code}`} className="btn btn-primary">
      Try it as a diner
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  );
}

export default async function Home() {
  // Demo mode is a Cloudflare runtime setting, so read it per request, not at build time.
  await connection();
  const demo = isDemo();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
      <Logo />
      {demo ? <span className="chip w-fit">Demo</span> : null}
      <div className="flex items-start gap-3">
        <QrCode className="mt-0.5 size-6 shrink-0 text-muted" aria-hidden />
        <p className="text-lg leading-snug text-ink">Diners order by scanning the QR code on their table.</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        {demo ? (
          <Suspense fallback={null}>
            <DemoLink />
          </Suspense>
        ) : null}
        <Link href="/admin/login" className="btn btn-ghost">
          Staff sign-in
        </Link>
      </div>
    </main>
  );
}
