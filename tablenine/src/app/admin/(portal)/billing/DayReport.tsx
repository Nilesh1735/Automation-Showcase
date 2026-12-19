import { Download } from "lucide-react";
import type { DayReport as Report } from "@/lib/admin-data";
import { formatPaise } from "@/lib/core";
import { paidVias, paidViaText } from "@/lib/payments";

export function DayReport({ report, day, gst }: { report: Report; day: string; gst: boolean }) {
  const tax = report.tax + report.roomTax;
  const sgst = Math.floor(tax / 2);
  const cgst = tax - sgst;
  const rows: [string, string][] = [
    ["Bills", String(report.count)],
    ["Voided", String(report.voided)],
    [report.roomCharge > 0 ? "Food" : "Subtotal", formatPaise(report.subtotal)],
    ["Discounts", formatPaise(report.discount)],
    ...(report.roomCharge > 0 ? ([["Rooms", formatPaise(report.roomCharge)]] as [string, string][]) : []),
    ...(gst
      ? ([
          ["CGST", formatPaise(cgst)],
          ["SGST", formatPaise(sgst)]
        ] as [string, string][])
      : ([["Tax", formatPaise(tax)]] as [string, string][])),
    ["Total", formatPaise(report.total)]
  ];
  return (
    <div className="card space-y-4 p-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="text-sm font-semibold">By payment mode</h3>
        <ul className="mt-1 divide-y divide-line text-sm">
          {paidVias.map((via) => (
            <li key={via} className="flex justify-between py-1.5">
              <span>
                {paidViaText(via)} <span className="text-muted">({report.byPaidVia[via].count})</span>
              </span>
              <span className="font-semibold">{formatPaise(report.byPaidVia[via].total)}</span>
            </li>
          ))}
        </ul>
      </div>
      <a href={`/admin/billing/export?day=${encodeURIComponent(day)}`} className="btn btn-ghost">
        <Download className="size-4" aria-hidden="true" />
        Download CSV
      </a>
    </div>
  );
}
