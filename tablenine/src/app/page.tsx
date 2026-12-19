import { ArrowRight, QrCode } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { contactQrSvg } from "@/components/qr-stand/qr";
import { loadStandBrand } from "@/components/qr-stand/standBrand";
import { StandPreview } from "@/components/qr-stand/StandPreview";
import { placeName } from "@/lib/core";
import { isDemo, staffViewPublic } from "@/lib/env";
import { tableQrSvg } from "@/lib/qr";
import { serviceClient } from "@/lib/supabase/server";

/** Every active table's and pickup point's QR code, read live so a replaced code shows its current one. */
async function TableCodes() {
  let tables: { label: string; code: string; pickup: boolean }[] = [];
  try {
    const { data } = await serviceClient()
      .from("dining_tables")
      .select("label, code, pickup")
      .eq("active", true)
      .order("position");
    tables = data ?? [];
  } catch {
    tables = [];
  }
  if (tables.length === 0) return <p className="text-sm text-muted">No tables are open right now.</p>;
  const codes = await Promise.all(tables.map(async (table) => ({ ...table, svg: await tableQrSvg(table.code) })));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {codes.map((table) => (
        <li key={table.code}>
          <Link
            href={`/t/${table.code}`}
            className="card flex flex-col items-center gap-2 p-3 transition-colors hover:border-ink"
          >
            <span
              className="block w-full [&>svg]:h-auto [&>svg]:w-full"
              role="img"
              aria-label={`QR code for ${placeName(table.label, table.pickup)}`}
              // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated on the server from our own table address
              dangerouslySetInnerHTML={{ __html: table.svg }}
            />
            <span className="text-[15px] font-semibold text-ink">{placeName(table.label, table.pickup)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The table stand as the first table's guests would see it, for showing a client. */
async function StandShowcase() {
  try {
    const client = serviceClient();
    const { data } = await client
      .from("dining_tables")
      .select("label, code, pickup")
      .eq("active", true)
      .order("position")
      .limit(1);
    const table = data?.[0];
    if (!table) return null;
    const [brand, qrSvg, contactSvg] = await Promise.all([
      loadStandBrand(client),
      tableQrSvg(table.code),
      contactQrSvg()
    ]);
    return (
      <section aria-labelledby="stand" className="flex flex-col gap-3">
        <h2 id="stand" className="text-xl font-semibold tracking-tight text-ink">
          How your stand looks
        </h2>
        <StandPreview
          placeLabel={placeName(table.label, table.pickup)}
          pickup={table.pickup}
          restaurant={brand.name}
          logoUrl={brand.logoUrl}
          qrSvg={qrSvg}
          contactSvg={contactSvg}
        />
      </section>
    );
  } catch {
    return null;
  }
}

function Showcase() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-4">
        <Logo />
        <h1 className="text-3xl font-semibold tracking-tight text-balance text-ink">
          QR ordering, billing and stock for restaurants, cafes and hotels
        </h1>
        <p className="max-w-xl text-lg leading-snug text-muted">
          Scan the code on a table, the counter or a hotel room with your phone and order. Open the staff view on this
          screen to watch the order reach the kitchen board.
        </p>
        <div className="flex flex-wrap gap-3">
          {staffViewPublic() && (
            <Link href="/staff-view" className="btn btn-ink">
              Open the staff view
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          )}
          <Link href="/admin/login" className="btn btn-ghost">
            Staff sign-in
          </Link>
        </div>
      </header>
      <Suspense fallback={<div className="h-96 rounded-3xl bg-soft" aria-hidden />}>
        <StandShowcase />
      </Suspense>
      <section aria-labelledby="tables" className="flex flex-col gap-3">
        <h2 id="tables" className="text-xl font-semibold tracking-tight text-ink">
          Scan a code to order
        </h2>
        <Suspense fallback={<div className="h-40 rounded-2xl bg-soft" />}>
          <TableCodes />
        </Suspense>
      </section>
    </main>
  );
}

export default async function Home() {
  // Demo mode is a Cloudflare runtime setting, so read it per request, not at build time.
  await connection();
  if (isDemo()) return <Showcase />;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
      <Logo />
      <div className="flex items-start gap-3">
        <QrCode className="mt-0.5 size-6 shrink-0 text-muted" aria-hidden />
        <p className="text-lg leading-snug text-ink">
          Guests order by scanning the QR code on their table or at the counter.
        </p>
      </div>
      <Link href="/admin/login" className="btn btn-ghost w-fit">
        Staff sign-in
      </Link>
    </main>
  );
}
