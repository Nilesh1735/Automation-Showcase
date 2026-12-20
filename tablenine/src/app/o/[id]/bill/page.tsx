import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { choiceLines, formatPaise, orderLabel, placeName } from "@/lib/core";
import { getBillForOrder, getOrderForDiner, getSettings } from "@/lib/data";
import { dinerMessage } from "@/lib/messages";
import { billDateTime, billLines, billPaymentText, gstSplit } from "@/lib/payments";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = { title: "Your bill" };

/** The guest's printable bill, reached with the same access key as the status page. */
export default async function BillPage({ params, searchParams }: PageProps<"/o/[id]/bill">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = typeof query.k === "string" ? query.k : "";
  const [order, settings] = await Promise.all([getOrderForDiner(id, token), getSettings()]);
  if (!order) notFound();
  const invoice = order.invoice_id ? await getBillForOrder(order.invoice_id) : null;
  const billed = invoice && !invoice.voided_at ? invoice : null;
  const sharedBill = billed !== null && billed.kind !== "order";
  const bill = billLines(order);
  const rate = order.tax_percent === null ? settings.tax_percent : Number(order.tax_percent);
  const gst = gstSplit(bill.tax, rate, settings.tax_label);
  const title = sharedBill ? "Order summary" : billed && settings.gstin ? "Tax invoice" : "Bill";

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 py-8 print:max-w-none print:p-0">
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <PrintButton />
        <Link href={`/o/${order.id}?k=${token}`} className="btn btn-ghost">
          Back to your order
        </Link>
      </div>

      <article data-receipt className="card p-5 print:border-0 print:p-0">
        <header className="text-center">
          <p className="text-xl font-semibold tracking-tight">{settings.restaurant_name}</p>
          {settings.address && <p className="mt-1 text-sm whitespace-pre-line text-muted">{settings.address}</p>}
          {settings.gstin && <p className="mt-1 text-sm">GSTIN {settings.gstin}</p>}
          <h1 className="mt-4 text-sm font-semibold tracking-wide uppercase">{title}</h1>
        </header>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 border-y border-line py-3 text-sm">
          {billed && (
            <>
              <dt className="text-muted">Bill no.</dt>
              <dd className="text-right font-medium">{billed.number}</dd>
            </>
          )}
          <dt className="text-muted">Order</dt>
          <dd className="text-right font-medium">{orderLabel(order.number)}</dd>
          <dt className="text-muted">Date</dt>
          <dd className="text-right">{billDateTime(order.created_at)}</dd>
          <dt className="text-muted">Place</dt>
          <dd className="text-right">{placeName(order.table_label, order.pickup, order.room)}</dd>
        </dl>

        <table className="mt-3 w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-muted">
              <th scope="col" className="py-1 font-medium">
                Item
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Qty
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Rate
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.id} className="align-top">
                <td className="py-1 pr-2">
                  {line.name}
                  {choiceLines(line.choices).map((choice) => (
                    <span key={choice} className="block text-xs text-muted">
                      {choice}
                    </span>
                  ))}
                </td>
                <td className="py-1 text-right">{line.quantity}</td>
                <td className="py-1 text-right">{formatPaise(line.unit)}</td>
                <td className="py-1 text-right">{formatPaise(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm tabular-nums">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatPaise(bill.subtotal)}</dd>
          </div>
          {bill.discount > 0 && (
            <div className="flex justify-between">
              <dt>{dinerMessage("discountLine")}</dt>
              <dd>−{formatPaise(bill.discount)}</dd>
            </div>
          )}
          {gst ? (
            <>
              <div className="flex justify-between">
                <dt>CGST ({gst.rate})</dt>
                <dd>{formatPaise(gst.cgst)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>SGST ({gst.rate})</dt>
                <dd>{formatPaise(gst.sgst)}</dd>
              </div>
            </>
          ) : (
            bill.tax > 0 && (
              <div className="flex justify-between">
                <dt>{settings.tax_label}</dt>
                <dd>{formatPaise(bill.tax)}</dd>
              </div>
            )
          )}
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatPaise(bill.total)}</dd>
          </div>
        </dl>

        <p className="mt-3 text-sm">
          <span className="text-muted">Payment: </span>
          <span className="font-medium">
            {billPaymentText(order.payment_method, order.payment_status, order.paid_via)}
          </span>
        </p>
        {sharedBill && (
          <p className="mt-1 text-sm text-muted">
            This order was billed together with others on bill {billed.number}. Ask the staff for that bill.
          </p>
        )}
        {order.status === "cancelled" && (
          <p className="mt-1 text-sm font-medium text-nonveg">This order was cancelled.</p>
        )}

        <p className="mt-5 text-center text-sm text-muted">
          {dinerMessage("orderThanks", { restaurant: settings.restaurant_name })}
        </p>
      </article>
    </main>
  );
}
