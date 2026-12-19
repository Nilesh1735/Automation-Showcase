import Link from "next/link";
import type { Invoice } from "@/lib/admin-data";
import { formatPaise, placeName } from "@/lib/core";
import { paidViaText } from "@/lib/payments";
import { indiaTime } from "./format";

export function BillsList({ invoices }: { invoices: Invoice[] }) {
  if (invoices.length === 0) return <p className="text-sm text-muted">No bills on this day.</p>;
  return (
    <ul className="card divide-y divide-line">
      {invoices.map((invoice) => (
        <li key={invoice.id}>
          <Link
            href={`/admin/billing/${invoice.id}`}
            className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-soft"
          >
            <span className="w-28 font-semibold">{invoice.number}</span>
            <span className="w-20 text-sm text-muted">{indiaTime(invoice.created_at)}</span>
            <span className="min-w-24 flex-1 text-sm">
              {placeName(invoice.place_label, false, invoice.room)}
              {invoice.guest_name && <span className="text-muted">, {invoice.guest_name}</span>}
            </span>
            <span className="text-sm text-muted">{paidViaText(invoice.paid_via)}</span>
            {invoice.paid_via_was && <span className="chip">Payment changed</span>}
            {invoice.voided_at && <span className="chip text-nonveg">Voided</span>}
            <span className={`w-24 text-right font-semibold ${invoice.voided_at ? "line-through" : ""}`}>
              {formatPaise(invoice.total_paise)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
