import { Suspense } from "react";
import { stockList, stockLog } from "@/lib/admin-data";
import { requireManager } from "@/lib/staff";
import { InventoryView } from "./InventoryView";

export const metadata = { title: "Stock" };

export default function InventoryPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Stock</h1>
      <Suspense fallback={<InventorySkeleton />}>
        <InventoryContent />
      </Suspense>
    </div>
  );
}

async function InventoryContent() {
  await requireManager();
  const [items, log] = await Promise.all([stockList(), stockLog(undefined, 50)]);
  return <InventoryView items={items} log={log} />;
}

function InventorySkeleton() {
  return (
    <div className="mt-4 space-y-3" aria-hidden="true">
      <div className="h-11 animate-pulse rounded-xl bg-line" />
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
    </div>
  );
}
