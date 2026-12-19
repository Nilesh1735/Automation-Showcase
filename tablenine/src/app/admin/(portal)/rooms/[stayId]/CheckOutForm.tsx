"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type SettleOrder, settleTotals } from "@/lib/billing";
import { formatPaise, parseRupees } from "@/lib/core";
import { deskPaidVias, paidViaText } from "@/lib/payments";
import { checkOutAction } from "../../../room-actions";
import { ConfirmDialog } from "../../menu/ConfirmDialog";

export function CheckOutForm({
  stayId,
  roomName,
  orders,
  canManage
}: {
  stayId: string;
  roomName: string;
  orders: SettleOrder[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [via, setVia] = useState<string>("cash");
  const [discount, setDiscount] = useState("");
  const [confirming, setConfirming] = useState(false);

  const discountPaise = discount.trim() === "" ? 0 : parseRupees(discount);
  const preview =
    discountPaise === null
      ? ({ ok: false, error: "Enter the discount in rupees, like 100 or 99.50." } as const)
      : orders.length === 0
        ? null
        : settleTotals(orders, discountPaise);
  const nothingOwed = orders.length === 0 || (preview?.ok === true && preview.total === 0);

  return (
    <div className="card space-y-4 p-4">
      <fieldset>
        <legend className="text-sm font-medium">Paid by</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {deskPaidVias.map((option) => (
            <label
              key={option}
              className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${
                via === option ? "border-ink bg-ink text-white" : "border-line bg-white"
              }`}
            >
              <input
                type="radio"
                name="paid-via"
                value={option}
                checked={via === option}
                onChange={() => setVia(option)}
                className="sr-only"
              />
              {paidViaText(option)}
            </label>
          ))}
        </div>
      </fieldset>

      {canManage && orders.length > 0 && (
        <div>
          <label htmlFor="discount" className="text-sm font-medium">
            Discount in rupees (optional)
          </label>
          <input
            id="discount"
            className="field mt-1"
            inputMode="decimal"
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            autoComplete="off"
          />
        </div>
      )}

      <div aria-live="polite">
        {preview?.ok === false && (
          <p className="text-sm text-nonveg" role="alert">
            {preview.error}
          </p>
        )}
        {preview?.ok && <p className="text-lg font-bold">To pay: {formatPaise(preview.total)}</p>}
      </div>

      <button
        type="button"
        className="btn btn-primary min-h-12 w-full"
        disabled={preview?.ok === false}
        onClick={() => setConfirming(true)}
      >
        {nothingOwed ? "Check out (nothing to pay)" : "Check out"}
      </button>

      {confirming && (
        <ConfirmDialog
          title={`Check out ${roomName}?`}
          confirmLabel="Check out"
          danger={false}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const result = await checkOutAction(stayId, via, discount);
            if (result.error) return { error: result.error };
            router.push(result.value?.invoiceId ? `/admin/billing/${result.value.invoiceId}` : "/admin/rooms");
            router.refresh();
            return { error: "" };
          }}
        >
          Check out {roomName}? The room bill is closed and the PIN stops working.
        </ConfirmDialog>
      )}
    </div>
  );
}
