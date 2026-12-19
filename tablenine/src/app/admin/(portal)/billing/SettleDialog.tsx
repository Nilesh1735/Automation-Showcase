"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/app/admin/(portal)/menu/Dialog";
import { settleOrdersAction } from "@/app/admin/billing-actions";
import { settleTotals } from "@/lib/billing";
import { formatPaise, parseRupees } from "@/lib/core";
import { type DeskPaidVia, deskPaidVias, paidViaText } from "@/lib/payments";
import type { OpenOrder } from "./OpenBills";

export function SettleDialog({
  place,
  orders,
  canDiscount,
  onClose
}: {
  place: string;
  orders: OpenOrder[];
  canDiscount: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [via, setVia] = useState<DeskPaidVia>("cash");
  const [discount, setDiscount] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const text = discount.trim();
  const discountPaise = text ? parseRupees(text) : 0;
  const totals = discountPaise === null ? null : settleTotals(orders, discountPaise);

  function settle() {
    setError("");
    start(async () => {
      const result = await settleOrdersAction(
        orders.map((order) => order.id),
        via,
        canDiscount ? text : ""
      );
      if (result.error || !result.value) {
        setError(result.error || "We couldn't settle the bill. Please try again.");
        return;
      }
      router.push(`/admin/billing/${result.value.invoiceId}`);
    });
  }

  return (
    <Dialog title={`Settle ${place}`} onClose={onClose}>
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="settle-via" className="label">
            Paid by
          </label>
          <select id="settle-via" className="field" value={via} onChange={(e) => setVia(e.target.value as DeskPaidVia)}>
            {deskPaidVias.map((mode) => (
              <option key={mode} value={mode}>
                {paidViaText(mode)}
              </option>
            ))}
          </select>
        </div>
        {canDiscount && (
          <div>
            <label htmlFor="settle-discount" className="label">
              Discount in rupees, before tax (optional)
            </label>
            <input
              id="settle-discount"
              className="field"
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="Like 50"
            />
          </div>
        )}
        <div aria-live="polite" className="rounded-xl bg-soft p-3 text-sm">
          {discountPaise === null ? (
            <p className="text-nonveg">Enter the discount in rupees, like 50 or 49.50.</p>
          ) : totals?.ok ? (
            <dl className="space-y-1">
              <Row name="Subtotal" value={formatPaise(totals.subtotal)} />
              {totals.discount > 0 && <Row name="Discount" value={`-${formatPaise(totals.discount)}`} />}
              <Row name="Tax" value={formatPaise(totals.tax)} />
              <Row name="Total" value={formatPaise(totals.total)} bold />
            </dl>
          ) : (
            <p className="text-nonveg">{totals?.error}</p>
          )}
        </div>
      </div>
      {error && (
        <p className="mt-3 text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-ink" onClick={settle} disabled={pending || !totals?.ok}>
          {pending ? "Settling…" : "Settle and make bill"}
        </button>
      </div>
    </Dialog>
  );
}

function Row({ name, value, bold = false }: { name: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : ""}`}>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
