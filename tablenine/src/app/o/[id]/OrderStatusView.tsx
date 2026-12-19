"use client";

import {
  Banknote,
  BedDouble,
  Check,
  ChefHat,
  CircleCheck,
  Clock,
  CookingPot,
  Gift,
  ReceiptText,
  Share2,
  ShoppingBag,
  Smartphone,
  Star,
  UtensilsCrossed
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { VegMark } from "@/components/VegMark";
import {
  choiceLines,
  finishedName,
  formatPaise,
  guestStatusText,
  type OrderStatus,
  orderLabel,
  placeName
} from "@/lib/core";
import type { Order } from "@/lib/data";
import { dinerMessage } from "@/lib/messages";
import {
  billSummaryText,
  guestView,
  normalPollMs,
  type PaidVia,
  type PaymentMethod,
  type PaymentStatus,
  pollInterval,
  whatsAppShareLink
} from "@/lib/payments";
import type { UpiPanel } from "@/lib/upi";
import { markUpiSentAction } from "./actions";

const stepsFor = (pickup: boolean, room: boolean): { status: OrderStatus; label: string; icon: typeof Check }[] => [
  { status: "placed", label: "Received", icon: Check },
  { status: "preparing", label: "Preparing", icon: CookingPot },
  { status: "ready", label: "Ready", icon: ChefHat },
  { status: "served", label: finishedName(pickup, room), icon: pickup ? ShoppingBag : UtensilsCrossed }
];

/** A page left open stops asking for updates after this long. */
const maxPollingMs = 3 * 60 * 60_000;

type Live = {
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  paid_via: PaidVia | null;
};

function readLive(value: unknown, current: Live): Live {
  const data = value as Partial<Live> | null;
  if (!data || typeof data.status !== "string" || typeof data.payment_status !== "string") return current;
  return {
    status: data.status,
    payment_status: data.payment_status,
    payment_method: typeof data.payment_method === "string" ? data.payment_method : current.payment_method,
    paid_via: typeof data.paid_via === "string" ? data.paid_via : (data.paid_via ?? current.paid_via)
  };
}

export function OrderStatusView({
  order,
  token,
  tableCode,
  restaurantName,
  taxLabel,
  upi,
  billUrl,
  reviewUrl,
  demo
}: {
  order: Order;
  token: string;
  tableCode: string;
  restaurantName: string;
  taxLabel: string;
  /** The UPI link and QR code, for an order to be paid by UPI. */
  upi: UpiPanel | null;
  /** The full address of this order's bill, for sharing. */
  billUrl: string;
  /** Where guests rate the venue, offered once the order is complete. Empty hides it. */
  reviewUrl: string;
  /** The showcase: the UPI panel asks guests not to send money. */
  demo: boolean;
}) {
  const [live, setLive] = useState<Live>({
    status: order.status,
    payment_status: order.payment_status,
    payment_method: order.payment_method,
    paid_via: order.paid_via
  });
  const [sendError, setSendError] = useState("");
  const [sending, startSending] = useTransition();
  const view = guestView({ ...live, room: order.room });
  const pollStart = useRef<number | null>(null);
  const waitingSince = useRef<number | null>(null);
  const liveRef = useRef(live);

  useEffect(() => {
    liveRef.current = live;
  });

  useEffect(() => {
    if (view.payment.kind === "upi-waiting") waitingSince.current ??= Date.now();
    else waitingSince.current = null;
  }, [view.payment.kind]);

  useEffect(() => {
    if (!view.polling) return;
    pollStart.current ??= Date.now();
    let timer: number | undefined;
    let stopped = false;
    const next = () => {
      const delay = pollInterval(guestView({ ...liveRef.current, room: order.room }), waitingSince.current, Date.now());
      if (stopped || delay === null || Date.now() - (pollStart.current ?? 0) > maxPollingMs) return;
      timer = window.setTimeout(tick, delay);
    };
    const tick = async () => {
      if (!document.hidden) {
        try {
          const response = await fetch(`/api/orders/${order.id}?k=${token}`, { cache: "no-store" });
          if (response.ok) {
            const data: unknown = await response.json();
            if (!stopped) setLive((current) => readLive(data, current));
          }
        } catch {
          // Offline for a moment: the next poll catches up.
        }
      }
      next();
    };
    timer = window.setTimeout(tick, view.payment.kind === "upi-waiting" ? 0 : normalPollMs);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [order.id, order.room, token, view.polling, view.payment.kind]);

  const iPaid = () =>
    startSending(async () => {
      setSendError("");
      try {
        const result = await markUpiSentAction(order.id, token);
        if (!result.ok) return setSendError(result.error);
        setLive((current) =>
          current.payment_status === "unpaid" ? { ...current, payment_status: "pending" } : current
        );
      } catch {
        setSendError("That didn't go through. Please try again, or tell the staff.");
      }
    });

  const steps = stepsFor(order.pickup, order.room);
  const reached = steps.findIndex((step) => step.status === live.status);
  const billPath = `/o/${order.id}/bill?k=${token}`;
  const shareLink = whatsAppShareLink(
    billSummaryText({
      restaurantName,
      orderNumber: order.number,
      totalPaise: order.total_paise,
      paid: view.payment.kind === "paid" ? live.payment_method : null,
      billUrl
    })
  );

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 py-8">
      <p className="text-sm font-medium text-muted">{restaurantName}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">Order {orderLabel(order.number)}</h1>
      <p className="mt-1 text-muted">
        {order.pickup
          ? `${order.table_label}. Show this number when you collect.`
          : placeName(order.table_label, false, order.room)}
      </p>

      {view.stage === "complete" ? (
        <section className="card mt-6 p-5 text-center" aria-live="polite">
          <CircleCheck className="mx-auto size-12 text-veg" aria-hidden />
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">Order complete</h2>
          <p className="mt-1 text-muted">
            {view.payment.kind === "room"
              ? `${finishedName(order.pickup, order.room)}. ${view.payment.text}`
              : `${finishedName(order.pickup, order.room)} and paid. Thank you.`}
          </p>
          {view.payment.kind === "paid" && <p className="mt-1 text-sm font-medium text-veg">{view.payment.text}</p>}
          <Link href={billPath} className="btn btn-ink mt-4 w-full">
            <ReceiptText className="size-4" aria-hidden />
            View bill
          </Link>
          {reviewUrl && (
            <div className="mt-5 border-t border-line pt-5">
              <h3 className="font-semibold">How was everything?</h3>
              <p className="mt-1 flex justify-center gap-1 text-amber-500" aria-hidden>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className="size-6 fill-current" />
                ))}
              </p>
              <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost mt-3 w-full">
                Rate us on Google
              </a>
            </div>
          )}
        </section>
      ) : (
        <section className="card mt-6 p-5">
          <p className="text-lg font-semibold" aria-live="polite">
            {guestStatusText(live.status, { pickup: order.pickup, room: order.room })}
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
      )}

      {view.stage === "active" && (
        <section className="card mt-4 p-5" aria-labelledby="pay-title" aria-live="polite">
          {view.payment.kind === "paid" && (
            <div className="flex items-center gap-3">
              <CircleCheck className="size-9 shrink-0 text-veg" aria-hidden />
              <div>
                <h2 id="pay-title" className="text-lg font-semibold">
                  Paid. Thank you.
                </h2>
                <p className="text-sm font-medium text-veg">{view.payment.text}</p>
              </div>
            </div>
          )}
          {view.payment.kind === "counter" && (
            <div className="flex items-center gap-3">
              <Banknote className="size-8 shrink-0 text-muted" aria-hidden />
              <div>
                <h2 id="pay-title" className="text-lg font-semibold">
                  {view.payment.text}
                </h2>
                <p className="text-sm text-muted">
                  {order.room
                    ? "Cash, card or UPI when your order reaches your room."
                    : order.pickup
                      ? "Cash, card or UPI when you collect your order."
                      : "Cash, card or UPI after your meal."}
                </p>
              </div>
            </div>
          )}
          {view.payment.kind === "room" && (
            <div className="flex items-center gap-3">
              <BedDouble className="size-8 shrink-0 text-muted" aria-hidden />
              <h2 id="pay-title" className="text-lg font-semibold">
                {view.payment.text}
              </h2>
            </div>
          )}
          {view.payment.kind === "refunded" && (
            <h2 id="pay-title" className="text-lg font-semibold">
              {view.payment.text}
            </h2>
          )}
          {view.payment.kind === "upi-waiting" && (
            <div className="flex items-center gap-3">
              <Clock className="size-8 shrink-0 text-amber-600" aria-hidden />
              <div>
                <h2 id="pay-title" className="text-lg font-semibold">
                  Waiting for the staff to confirm your payment
                </h2>
                <p className="text-sm text-muted">This page updates by itself once they mark it paid.</p>
              </div>
            </div>
          )}
          {view.payment.kind === "upi-due" &&
            (upi ? (
              <div>
                <h2 id="pay-title" className="text-lg font-semibold">
                  Pay {formatPaise(order.total_paise)} by UPI
                </h2>
                {demo && (
                  <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
                    The prices here are examples. Please don't send money.
                  </p>
                )}
                <p className="mt-2 text-sm text-muted">
                  To {upi.payee}, UPI ID <span className="font-medium break-all text-ink">{upi.upiId}</span>
                </p>
                <a href={upi.link} className="btn btn-primary mt-4 hidden w-full pointer-coarse:flex">
                  <Smartphone className="size-4" aria-hidden />
                  Open UPI app
                </a>
                <div
                  className="mx-auto mt-4 w-56 max-w-full rounded-xl border border-line bg-white p-2 [&_svg]:h-auto [&_svg]:w-full"
                  role="img"
                  aria-label={`UPI QR code to pay ${formatPaise(order.total_paise)}`}
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is made on the server by the qrcode package
                  dangerouslySetInnerHTML={{ __html: upi.qr }}
                />
                <p className="mt-2 text-center text-sm text-muted">
                  Scan with any UPI app, or open your UPI app above.
                </p>
                <button type="button" className="btn btn-ink mt-4 w-full" onClick={iPaid} disabled={sending}>
                  {sending ? "Telling the staff…" : "I've paid"}
                </button>
                <p className="mt-2 text-center text-xs text-muted">
                  Tap this after the payment goes through. The staff check it and mark your order paid.
                </p>
                {sendError && (
                  <p role="alert" className="mt-2 text-sm text-nonveg">
                    {sendError}
                  </p>
                )}
              </div>
            ) : (
              <h2 id="pay-title" className="text-lg font-semibold">
                Please pay at the counter.
              </h2>
            ))}
        </section>
      )}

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
                {choiceLines(item.choices).map((line) => (
                  <span key={line} className="block text-sm text-muted">
                    {line}
                  </span>
                ))}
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
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link href={billPath} className="btn btn-ghost btn-small min-h-11">
            <ReceiptText className="size-4" aria-hidden />
            View bill
          </Link>
          <a href={shareLink} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small min-h-11">
            <Share2 className="size-4" aria-hidden />
            Share bill on WhatsApp
          </a>
        </div>
      </section>

      <p className="mt-5 text-center text-sm text-muted">
        {dinerMessage("orderThanks", { restaurant: restaurantName })}
        {view.stage === "active" && " Keep this page open to follow your order."}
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
