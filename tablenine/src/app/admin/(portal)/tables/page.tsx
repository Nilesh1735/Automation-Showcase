import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
import type { DiningTable } from "@/lib/data";
import { siteUrl } from "@/lib/env";
import { requireManager } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { AddTableForm } from "./AddTableForm";
import { TableCard } from "./TableCard";

export default function TablesPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Tables, counters and QR codes</h1>
      <Suspense fallback={<TablesSkeleton />}>
        <TablesContent />
      </Suspense>
    </div>
  );
}

async function TablesContent() {
  await requireManager();
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("id, label, code, active, position, pickup, room")
    .order("position");
  if (error) {
    return (
      <p className="mt-4 text-sm text-nonveg" role="alert">
        The tables couldn't be loaded. Please refresh the page.
      </p>
    );
  }
  const base = siteUrl();
  const tables = await Promise.all(
    ((data ?? []) as DiningTable[]).map(async (table) => {
      const url = `${base}/t/${table.code}`;
      const svg = await QRCode.toString(url, {
        type: "svg",
        margin: 1,
        errorCorrectionLevel: "M"
      });
      return { table, url, svg };
    })
  );

  return (
    <div className="mt-4 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <AddTableForm />
        {tables.some((entry) => entry.table.active) && (
          <Link href="/admin/tables/print" className="btn btn-ink">
            Print all
          </Link>
        )}
      </div>

      {tables.length === 0 ? (
        <p className="card p-6 text-center text-sm text-muted">
          Nothing here yet. Add a table, a counter where guests order and collect, or a hotel room, then print its QR
          code and put it in place.
        </p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {tables.map(({ table, url, svg }) => (
            <li key={table.id}>
              <TableCard table={table} url={url} svg={svg} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TablesSkeleton() {
  return (
    <div className="mt-4 space-y-3" aria-hidden="true">
      <div className="h-16 animate-pulse rounded-2xl bg-line" />
      <div className="h-48 animate-pulse rounded-2xl bg-line" />
      <div className="h-48 animate-pulse rounded-2xl bg-line" />
    </div>
  );
}
