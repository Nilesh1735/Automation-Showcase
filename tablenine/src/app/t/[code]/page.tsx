import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { textOn } from "@/lib/core";
import { type DiningTable, getMenu, getSettings, getTableByCode } from "@/lib/data";
import { phoneCheckAvailable } from "@/lib/diner";
import { isDemo, razorpayKeys } from "@/lib/env";
import { ordersOpen } from "@/lib/pause";
import { upiReady } from "@/lib/payments";
import { turnstileWidget } from "@/lib/turnstile";
import { Ordering } from "./Ordering";

export const metadata: Metadata = { title: "Order from your phone" };

/**
 * The guest's page, opened from the QR code on a table or at a pickup point. The table is checked before the page starts streaming, so
 * an old or unknown code gets a real 404 status.
 */
export default async function TablePage({ params }: PageProps<"/t/[code]">) {
  const { code } = await params;
  const table = await getTableByCode(code);
  if (!table) notFound();
  return (
    <Suspense fallback={<MenuSkeleton />}>
      <TableMenu code={code} table={table} />
    </Suspense>
  );
}

async function TableMenu({ code, table }: { code: string; table: DiningTable }) {
  const [settings, menu, turnstile] = await Promise.all([getSettings(), getMenu(), turnstileWidget()]);
  const style = { "--accent": settings.brand_color, "--on-accent": textOn(settings.brand_color) } as CSSProperties;
  return (
    <div style={style}>
      <Ordering
        tableCode={code}
        tableLabel={table.label}
        pickup={table.pickup}
        room={table.room}
        settings={{
          ...settings,
          // The guest page has one switch: the one for this place, a room or the restaurant.
          accepting_orders: ordersOpen(settings, table.room),
          pay_online: settings.pay_online && razorpayKeys() !== null,
          pay_upi: upiReady(settings)
        }}
        categories={menu.categories}
        items={menu.items}
        phoneCheck={phoneCheckAvailable()}
        demo={isDemo()}
        turnstile={turnstile}
      />
    </div>
  );
}

function MenuSkeleton() {
  return (
    <div
      className="mx-auto max-w-2xl animate-pulse px-4 pt-6"
      role="status"
      aria-busy="true"
      aria-label="Loading the menu"
    >
      <div className="h-7 w-48 rounded-lg bg-soft" />
      <div className="mt-3 h-4 w-64 rounded bg-soft" />
      <div className="mt-8 flex gap-2">
        {[1, 2, 3, 4].map((key) => (
          <div key={key} className="h-9 w-24 rounded-full bg-soft" />
        ))}
      </div>
      {[1, 2, 3, 4, 5].map((key) => (
        <div key={key} className="mt-4 h-24 rounded-2xl bg-soft" />
      ))}
    </div>
  );
}
