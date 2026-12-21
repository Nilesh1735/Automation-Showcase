import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { billUrl } from "@/lib/bill";
import { textOn } from "@/lib/core";
import { getOrderForDiner, getOrderRating, getSettings } from "@/lib/data";
import { isDemo } from "@/lib/env";
import { upiPanel } from "@/lib/upi";
import { OrderStatusView } from "./OrderStatusView";

export const metadata: Metadata = { title: "Your order" };

/**
 * The diner's order status, reached only through the link with its token. It renders only once the order is found,
 * so a wrong id or token gets a real 404 status.
 */
export default async function OrderPage({ params, searchParams }: PageProps<"/o/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = typeof query.k === "string" ? query.k : "";
  const tableCode = typeof query.t === "string" && /^[0-9a-f]{24}$/.test(query.t) ? query.t : "";
  const [order, settings] = await Promise.all([getOrderForDiner(id, token), getSettings()]);
  if (!order) notFound();
  const [upi, rating] = await Promise.all([upiPanel(order, settings), getOrderRating(order.id)]);
  const style = { "--accent": settings.brand_color, "--on-accent": textOn(settings.brand_color) } as CSSProperties;
  return (
    <div style={style}>
      <OrderStatusView
        order={order}
        token={token}
        tableCode={tableCode}
        restaurantName={settings.restaurant_name}
        taxLabel={settings.tax_label}
        upi={upi}
        billUrl={billUrl(order.id, token)}
        reviewUrl={settings.review_url}
        rating={rating}
        demo={isDemo()}
      />
    </div>
  );
}
