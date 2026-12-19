import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getStayBill } from "@/lib/admin-data";
import { settleTotals } from "@/lib/billing";
import { choiceLines, formatPaise, orderLabel, placeName } from "@/lib/core";
import { canManage } from "@/lib/roles";
import { requireFrontDesk } from "@/lib/staff";
import { CheckOutForm } from "./CheckOutForm";

export const metadata = { title: "Room bill" };

const timeText = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  });

export default function StayPage(props: { params: Promise<{ stayId: string }> }) {
  return (
    <div className="space-y-5">
      <Link href="/admin/rooms" className="text-sm text-muted underline">
        Back to rooms
      </Link>
      <Suspense fallback={<div aria-hidden className="h-64 animate-pulse rounded-2xl bg-white" />}>
        <Bill params={props.params} />
      </Suspense>
    </div>
  );
}

async function Bill({ params }: { params: Promise<{ stayId: string }> }) {
  const staff = await requireFrontDesk();
  const { stayId } = await params;
  const bill = await getStayBill(stayId);
  if (!bill) notFound();
  const { stay, billed } = bill;
  const title = `${placeName(stay.room_label, false, true)}, ${stay.guest_name}`;
  const closed = stay.closed_at !== null;
  const totals = settleTotals(billed, 0);

  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted">Since {timeText(stay.opened_at)}</p>
      </div>
      {closed ? (
        <div className="card p-5" aria-live="polite">
          <p className="font-semibold">Checked out</p>
          {stay.invoice_id && (
            <Link href={`/admin/billing/${stay.invoice_id}`} className="btn btn-primary mt-3 min-h-11">
              View bill
            </Link>
          )}
        </div>
      ) : (
        <>
          {billed.length === 0 ? (
            <div className="card p-5">
              <p className="text-sm text-muted">No orders on this bill.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {billed.map((order) => (
                <li key={order.id} className="card p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold">
                      {orderLabel(order.number)}{" "}
                      <span className="text-sm font-normal text-muted">{timeText(order.created_at)}</span>
                    </p>
                    <p className="font-semibold">{formatPaise(order.total_paise)}</p>
                  </div>
                  <ul className="mt-2 space-y-1 text-sm">
                    {order.order_items.map((item) => (
                      <li key={item.id}>
                        {item.quantity} x {item.name}
                        {choiceLines(item.choices).map((line) => (
                          <span key={line} className="block text-xs text-muted">
                            {line}
                          </span>
                        ))}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {totals.ok && (
            <dl className="card space-y-1 p-4 text-sm">
              <Row label="Subtotal" value={formatPaise(totals.subtotal)} />
              <Row label="Discount" value={formatPaise(totals.discount)} />
              <Row label="Tax" value={formatPaise(totals.tax)} />
              <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd>{formatPaise(totals.total)}</dd>
              </div>
            </dl>
          )}
          <CheckOutForm
            stayId={stay.id}
            roomName={placeName(stay.room_label, false, true)}
            orders={billed.map((order) => ({
              subtotal_paise: order.subtotal_paise,
              discount_paise: order.discount_paise,
              tax_paise: order.tax_paise,
              tax_percent: order.tax_percent
            }))}
            canManage={canManage(staff.role)}
          />
        </>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
