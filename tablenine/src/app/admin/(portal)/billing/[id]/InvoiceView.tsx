"use client";

import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { Invoice } from "@/lib/admin-data";
import { choiceLines, formatPaise, placeName } from "@/lib/core";
import type { Order } from "@/lib/data";
import { billDateTime, gstSplit, paidViaText } from "@/lib/payments";
import { clearReceipt, printReceipt, type ReceiptPaper, receiptPaperNames, receiptPapers } from "@/lib/receipt-print";

export function InvoiceView({
  invoice,
  orders,
  restaurant,
  children
}: {
  invoice: Invoice;
  orders: Order[];
  restaurant: { name: string; address: string; gstin: string | null; taxLabel: string };
  children?: React.ReactNode;
}) {
  const receipt = useRef<HTMLElement>(null);

  function print(paper: ReceiptPaper | "a4") {
    if (paper === "a4") {
      clearReceipt();
      window.print();
    } else if (receipt.current) printReceipt(receipt.current, paper);
  }

  const lines = orders.flatMap((order) => order.order_items);
  const taxable = invoice.subtotal_paise - invoice.discount_paise;
  const split =
    invoice.tax_percent === null ? null : gstSplit(invoice.tax_paise, invoice.tax_percent, restaurant.taxLabel);
  const place = placeName(invoice.place_label, orders[0]?.pickup ?? false, invoice.room);
  const roomNights = invoice.room_charge_paise > 0 ? invoice.room_nights : null;
  const roomRate = invoice.room_rate_paise ?? 0;
  const hasFood = lines.length > 0 || invoice.subtotal_paise > 0;
  const roomSplit =
    roomNights !== null && invoice.room_tax_percent !== null
      ? gstSplit(invoice.room_tax_paise, invoice.room_tax_percent, restaurant.taxLabel)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link href="/admin/billing" className="btn btn-ghost btn-small">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Billing
        </Link>
        {receiptPapers.map((paper) => (
          <button key={paper} type="button" className="btn btn-ink btn-small" onClick={() => print(paper)}>
            <Printer className="size-4" aria-hidden="true" />
            Print {receiptPaperNames[paper]}
          </button>
        ))}
        <button type="button" className="btn btn-ink btn-small" onClick={() => print("a4")}>
          <Printer className="size-4" aria-hidden="true" />
          Print A4
        </button>
      </div>

      <article
        ref={receipt}
        data-receipt
        className="card mx-auto max-w-xl p-6 print:w-full print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        {invoice.voided_at && (
          <p className="mb-4 rounded-xl border border-nonveg bg-nonveg/10 p-3 text-center font-bold text-nonveg">
            VOIDED: {invoice.void_reason}
          </p>
        )}
        <header className="text-center">
          <h1 className="text-xl font-bold">{restaurant.name}</h1>
          {restaurant.address && <p className="whitespace-pre-line text-sm text-muted">{restaurant.address}</p>}
          {restaurant.gstin && <p className="text-sm">GSTIN: {restaurant.gstin}</p>}
          <p className="mt-2 font-semibold uppercase tracking-wide">Tax invoice</p>
        </header>

        <dl className="mt-4 space-y-0.5 text-sm">
          <Meta name="Bill no." value={invoice.number} />
          <Meta name="Date" value={billDateTime(invoice.created_at)} />
          <Meta name="Place" value={place} />
          {invoice.guest_name && <Meta name="Guest" value={invoice.guest_name} />}
        </dl>

        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-y border-line text-left">
              <th className="py-1.5 font-semibold">Item</th>
              <th className="py-1.5 text-right font-semibold">Qty</th>
              <th className="py-1.5 text-right font-semibold">Rate</th>
              <th className="py-1.5 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="align-top">
                <td className="py-1.5 pr-2">
                  {line.name}
                  {line.choices && (
                    <span className="block text-xs text-muted">{choiceLines(line.choices).join(", ")}</span>
                  )}
                </td>
                <td className="py-1.5 text-right">{line.quantity}</td>
                <td className="py-1.5 text-right">{formatPaise(line.unit_price_paise)}</td>
                <td className="py-1.5 text-right">{formatPaise(line.unit_price_paise * line.quantity)}</td>
              </tr>
            ))}
            {roomNights !== null && (
              <tr className="align-top">
                <td className="py-1.5 pr-2">
                  Room stay
                  <span className="block text-xs text-muted">
                    {roomNights === 1 ? "1 night" : `${roomNights} nights`}
                  </span>
                </td>
                <td className="py-1.5 text-right">{roomNights}</td>
                <td className="py-1.5 text-right">{formatPaise(roomRate)}</td>
                <td className="py-1.5 text-right">{formatPaise(invoice.room_charge_paise)}</td>
              </tr>
            )}
          </tbody>
        </table>

        {roomNights === null ? (
          <dl className="mt-3 space-y-1 border-t border-line pt-2 text-sm">
            <Total name="Subtotal" value={formatPaise(invoice.subtotal_paise)} />
            {invoice.discount_paise > 0 && <Total name="Discount" value={`-${formatPaise(invoice.discount_paise)}`} />}
            <Total name="Taxable value" value={formatPaise(taxable)} />
            {invoice.tax_percent !== null && split ? (
              <>
                <Total name={`CGST ${split.rate}`} value={formatPaise(split.cgst)} />
                <Total name={`SGST ${split.rate}`} value={formatPaise(split.sgst)} />
              </>
            ) : (
              <Total name="Tax" value={formatPaise(invoice.tax_paise)} />
            )}
            <Total name="Total" value={formatPaise(invoice.total_paise)} bold />
          </dl>
        ) : (
          <dl className="mt-3 space-y-1 border-t border-line pt-2 text-sm">
            {hasFood && (
              <>
                <Total name="Food subtotal" value={formatPaise(invoice.subtotal_paise)} />
                {invoice.discount_paise > 0 && (
                  <Total name="Discount on food" value={`-${formatPaise(invoice.discount_paise)}`} />
                )}
                <Total name="Taxable value, food" value={formatPaise(taxable)} />
                {invoice.tax_percent !== null && split ? (
                  <>
                    <Total name={`CGST ${split.rate} on food`} value={formatPaise(split.cgst)} />
                    <Total name={`SGST ${split.rate} on food`} value={formatPaise(split.sgst)} />
                  </>
                ) : (
                  <Total name="Tax on food" value={formatPaise(invoice.tax_paise)} />
                )}
                <Total name="Food total" value={formatPaise(taxable + invoice.tax_paise)} strong />
              </>
            )}
            <Total name="Taxable value, room" value={formatPaise(invoice.room_charge_paise)} />
            {roomSplit ? (
              <>
                <Total name={`CGST ${roomSplit.rate} on room`} value={formatPaise(roomSplit.cgst)} />
                <Total name={`SGST ${roomSplit.rate} on room`} value={formatPaise(roomSplit.sgst)} />
              </>
            ) : (
              <Total name="Tax on room" value={formatPaise(invoice.room_tax_paise)} />
            )}
            <Total name="Room total" value={formatPaise(invoice.room_charge_paise + invoice.room_tax_paise)} strong />
            <Total name="Total" value={formatPaise(invoice.total_paise)} bold />
          </dl>
        )}
        <p className="mt-3 text-sm">Paid by {paidViaText(invoice.paid_via)}</p>
        {invoice.paid_via_was && invoice.paid_via_changed_at && (
          <p className="mt-1 text-sm text-muted print:hidden">
            First recorded as {paidViaText(invoice.paid_via_was)}. Changed by a manager on{" "}
            {billDateTime(invoice.paid_via_changed_at)}.
          </p>
        )}
      </article>

      {children && <div className="mx-auto max-w-xl print:hidden">{children}</div>}
    </div>
  );
}

function Meta({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{name}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function Total({
  name,
  value,
  bold = false,
  strong = false
}: {
  name: string;
  value: string;
  bold?: boolean;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex justify-between ${bold ? "border-t border-line pt-1 text-base font-bold" : strong ? "pb-1 font-semibold" : ""}`}
    >
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
