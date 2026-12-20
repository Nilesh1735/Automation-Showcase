import { Suspense } from "react";
import { requireStaff } from "@/lib/staff";
import { PrinterSetup } from "./PrinterSetup";

export const metadata = { title: "KOT printer" };

export default function PrinterPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">KOT printer</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl bg-white" aria-hidden />}>
        <Setup />
      </Suspense>
    </div>
  );
}

async function Setup() {
  const staff = await requireStaff();
  return <PrinterSetup kitchen={staff.role === "kitchen"} />;
}
