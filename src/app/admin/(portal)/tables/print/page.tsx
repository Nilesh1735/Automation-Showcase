import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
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
  const [tablesResult, settings] = await Promise.all([
    supabase.from("dining_tables").select("id, label, code, active, position").eq("active", true).order("position"),
    supabase.from("settings").select("restaurant_name").eq("id", true).maybeSingle()
  ]);
  const restaurant = settings.data?.restaurant_name ?? "";
  const base = siteUrl();
  const tables = await Promise.all(
    ((tablesResult.data ?? []) as DiningTable[]).map(async (table) => ({
      table,
      svg: await QRCode.toString(`${base}/t/${table.code}`, {
        type: "svg",
        margin: 1,
        errorCorrectionLevel: "M"
      })
    }))
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Print QR codes</h1>
          <p className="mt-1 text-sm text-muted">
            One card for each active table. In the print window, choose A4 paper.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/tables" className="btn btn-ghost">
            Back to tables
          </Link>
          {tables.length > 0 && <PrintButton />}
        </div>
      </div>

      {tables.length === 0 ? (
        <p className="card mt-5 p-6 text-center text-sm text-muted">
          No active tables to print. Add or reactivate a table first.
        </p>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 print:mt-0 print:grid-cols-2 print:gap-[6mm]">
          {tables.map(({ table, svg }) => (
            <li
              key={table.id}
              className="flex break-inside-avoid flex-col items-center rounded-2xl border border-line bg-white p-5 text-center print:h-[132mm] print:justify-center print:rounded-none print:border-ink"
            >
              {restaurant && <p className="text-lg font-semibold">{restaurant}</p>}
              <p className="mt-1 text-3xl font-bold tracking-tight">Table {table.label}</p>
              <div
                role="img"
                aria-label={`QR code for table ${table.label}`}
                className="mt-3 aspect-square w-full max-w-64 [&>svg]:size-full print:max-w-[70mm]"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated on the server from our own table address
                dangerouslySetInnerHTML={{ __html: svg }}
              />
              <p className="mt-3 text-base">Scan to see the menu and order</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
