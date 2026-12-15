"use client";

import { Check, ChefHat, CookingPot, Gift, ShoppingBag, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { VegMark } from "@/components/VegMark";
import { dinerStatus, finishedName, formatPaise, type OrderStatus, orderLabel, pickupStatus } from "@/lib/core";
import type { Order } from "@/lib/data";
import { dinerMessage } from "@/lib/messages";

const stepsFor = (pickup: boolean): { status: OrderStatus; label: string; icon: typeof Check }[] => [
  { status: "placed", label: "Received", icon: Check },
  { status: "preparing", label: "Preparing", icon: CookingPot },
  { status: "ready", label: "Ready", icon: ChefHat },
  { status: "served", label: finishedName(pickup), icon: pickup ? ShoppingBag : UtensilsCrossed }
];

const paymentText = {
  unpaid: "Pay at the counter",
  pending: "Payment not finished. Please pay at the counter.",
  paid: "Paid online",
  failed: "Payment failed. Please pay at the counter.",
  refunded: "Refunded"
} as const;

export function OrderStatusView({
  order,
  token,
  tableCode,
  restaurantName,
  taxLabel
}: {
  order: Order;
  token: string;
  tableCode: string;
  restaurantName: string;
  taxLabel: string;
}) {
  const [live, setLive] = useState({ status: order.status, payment_status: order.payment_status });

  useEffect(() => {
    if (live.status === "served" || live.status === "cancelled") return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const response = await fetch(`/api/orders/${order.id}?k=${token}`, { cache: "no-store" });
        if (response.ok) setLive(await response.json());
      } catch {
        // Offline for a moment: the next poll catches up.
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [order.id, token, live.status]);

  const steps = stepsFor(order.pickup);
  const reached = steps.findIndex((step) => step.status === live.status);

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 py-8">
      <p className="text-sm font-medium text-muted">{restaurantName}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">Order {orderLabel(order.number)}</h1>
      <p className="mt-1 text-muted">
        {order.pickup ? `${order.table_label}. Show this number when you collect.` : `Table ${order.table_label}`}
      </p>

      <section className="card mt-6 p-5">
        <p className="text-lg font-semibold" aria-live="polite">
          {(order.pickup ? pickupStatus : dinerStatus)[live.status]}
        </p>
        {live.status !== "cancelled" && (
          <ol className="mt-5 grid grid-cols-4 gap-1">
            {steps.map((step, index) => {
              const done = index <= reached;
              const Icon = step.icon;
              return (
                <li key={step.status} className="flex flex-col items-center gap-2 text-center">
                  <span
                    className={`grid size-10 place-items-center rounded-full transition-colors ${done ? "bg-accent text-on-accent" : "bg-soft text-muted"}`}
                    aria-hidden
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className={`text-xs font-medium ${done ? "text-ink" : "text-muted"}`}>
                    {step.label}
                    <span className="sr-only">{done ? " (done)" : " (waiting)"}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="card mt-4 p-5" aria-labelledby="items-title">
        <h2 id="items-title" className="font-semibold">
          Your items
        </h2>
        <ul className="mt-3 space-y-2">
          {order.order_items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 text-[15px]">
              <VegMark veg={item.veg} />
              <span className="flex-1">
                {item.quantity} × {item.name}
                {item.choices && <span className="block text-sm text-muted">{item.choices}</span>}
              </span>
              <span className="tabular-nums">{formatPaise(item.unit_price_paise * item.quantity)}</span>
            </li>
          ))}
        </ul>
        {order.offer_text && (
          <p className="mt-3 flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/5 px-3 py-2 text-sm font-medium">
            <Gift className="size-4 shrink-0 text-accent" aria-hidden />
            {dinerMessage("orderOffer", { offer: order.offer_text })}
          </p>
        )}
        {order.note && <p className="mt-3 overflow-hidden text-sm break-words text-muted">Note: {order.note}</p>}
        <dl className="mt-4 space-y-1 border-t border-line pt-3 text-[15px] tabular-nums">
          {order.discount_paise > 0 && (
            <div className="flex justify-between font-medium text-veg">
              <dt>{dinerMessage("discountLine")}</dt>
              <dd>−{formatPaise(order.discount_paise)}</dd>
            </div>
          )}
          {order.tax_paise > 0 && (
            <div className="flex justify-between text-muted">
              <dt>{taxLabel}</dt>
              <dd>{formatPaise(order.tax_paise)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{formatPaise(order.total_paise)}</dd>
          </div>
        </dl>
        <p className={`mt-3 text-sm font-medium ${live.payment_status === "paid" ? "text-veg" : "text-ink"}`}>
          {paymentText[live.payment_status]}
        </p>
      </section>

      <p className="mt-5 text-center text-sm text-muted">
        {dinerMessage("orderThanks", { restaurant: restaurantName })} Keep this page open to follow your order.
      </p>
      {tableCode && (
        <Link href={`/t/${tableCode}`} className="btn btn-ghost mt-4 w-full">
          Order something else
        </Link>
      )}
      <p className="mt-10 text-center text-xs text-muted">Powered by TableNine</p>
    </main>
  );
}
