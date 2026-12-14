import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { textOn } from "@/lib/core";
import { getOrderForDiner, getSettings } from "@/lib/data";
import { OrderStatusView } from "./OrderStatusView";

export const metadata: Metadata = { title: "Your order" };

/** The diner's order status, reached only through the link with its token. */
export default function OrderPage(props: PageProps<"/o/[id]">) {
  return (
    <Suspense
      fallback={<div className="mx-auto mt-16 h-40 max-w-md animate-pulse rounded-3xl bg-soft" aria-busy="true" />}
    >
      <OrderContent {...props} />
    </Suspense>
  );
}

async function OrderContent({ params, searchParams }: PageProps<"/o/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = typeof query.k === "string" ? query.k : "";
  const tableCode = typeof query.t === "string" && /^[0-9a-f]{24}$/.test(query.t) ? query.t : "";
  const [order, settings] = await Promise.all([getOrderForDiner(id, token), getSettings()]);
  if (!order) notFound();
  const style = { "--accent": settings.brand_color, "--on-accent": textOn(settings.brand_color) } as CSSProperties;
  return (
    <div style={style}>
      <OrderStatusView
        order={order}
        token={token}
        tableCode={tableCode}
        restaurantName={settings.restaurant_name}
        taxLabel={settings.tax_label}
      />
    </div>
  );
}
