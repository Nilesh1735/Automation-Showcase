import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
import { StandBack, StandFront } from "@/components/qr-stand/faces";
import { contactQrSvg } from "@/components/qr-stand/qr";
import { StandPreview } from "@/components/qr-stand/StandPreview";
import { loadStandBrand } from "@/components/qr-stand/standBrand";
import { placeName } from "@/lib/core";
import type { DiningTable } from "@/lib/data";
import { siteUrl } from "@/lib/env";
import { requireManager } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { PrintButton } from "./PrintButton";

const printStyles = `
@page { size: A4; margin: 10mm; }
@media print {
  header { display: none !important; }
  main { max-width: none !important; padding: 0 !important; }
  body, div { background: #fff !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

export default function PrintPage() {
  return (
    <div>
      <style>{printStyles}</style>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-line" aria-hidden="true" />}>
        <PrintSheet />
      </Suspense>
    </div>
  );
}

async function PrintSheet() {
  await requireManager();
  const supabase = await staffClient();
  const [tablesResult, brand, contactSvg] = await Promise.all([
    supabase
      .from("dining_tables")
      .select("id, label, code, active, position, pickup, room")
      .eq("active", true)
      .order("position"),
    loadStandBrand(supabase),
    contactQrSvg()
  ]);
  const base = siteUrl();
  const stands = await Promise.all(
    ((tablesResult.data ?? []) as DiningTable[]).map(async (table) => ({
      id: table.id,
      pickup: table.pickup,
      room: table.room,
      placeLabel: placeName(table.label, table.pickup, table.room),
      qrSvg: await QRCode.toString(`${base}/t/${table.code}`, { type: "svg", margin: 2, errorCorrectionLevel: "M" })
    }))
  );
  const faces = (stand: (typeof stands)[number]) => ({
    placeLabel: stand.placeLabel,
    pickup: stand.pickup,
    room: stand.room,
    restaurant: brand.name,
    logoUrl: brand.logoUrl,
    qrSvg: stand.qrSvg,
    contactSvg
  });
  const sheets: (typeof stands)[] = [];
  for (let i = 0; i < stands.length; i += 2) sheets.push(stands.slice(i, i + 2));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Print table stands</h1>
          <p className="mt-1 text-sm text-muted">
            One stand for each active table, pickup point and room. Choose A4 paper, print, then fold each strip along
            the dashed line so the front and back face outwards.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/tables" className="btn btn-ghost">
            Back to tables
          </Link>
          {stands.length > 0 && <PrintButton />}
        </div>
      </div>

      {stands.length === 0 ? (
        <p className="card mt-5 p-6 text-center text-sm text-muted">
          No active tables to print. Add or reactivate a table first.
        </p>
      ) : (
        <>
          <section aria-labelledby="stand-preview" className="mt-6 print:hidden">
            <h2 id="stand-preview" className="mb-3 text-lg font-semibold tracking-tight">
              How your stand looks
            </h2>
            <StandPreview {...faces(stands[0])} />
          </section>
          <h2 className="mt-8 text-lg font-semibold tracking-tight print:hidden">Cards to print</h2>
          <div className="mt-3 flex flex-col gap-8 print:mt-0 print:block">
            {sheets.map((sheet) => (
              <ul
                key={sheet[0].id}
                className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:flex print:h-[250mm] print:items-start print:justify-center print:gap-[6mm] print:break-inside-avoid print:break-after-page print:last:break-after-auto"
              >
                {sheet.map((stand) => (
                  <li key={stand.id} className="print:w-[90mm] print:shrink-0">
                    <p className="mb-2 text-sm font-semibold print:hidden">{stand.placeLabel}</p>
                    <div className="grid grid-cols-2 gap-3 print:block">
                      <div className="border border-line print:border-0 print:border-b print:border-dashed print:border-ink">
                        <StandFront {...faces(stand)} />
                      </div>
                      <div className="relative border border-line print:rotate-180 print:border-0">
                        <StandBack {...faces(stand)} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </>
      )}
    </>
  );
}
