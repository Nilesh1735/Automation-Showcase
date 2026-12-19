"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/app/admin/(portal)/menu/ConfirmDialog";
import { setInvoicePaidViaAction, voidInvoiceAction } from "@/app/admin/billing-actions";
import { type DeskPaidVia, deskPaidVias, type PaidVia, paidViaText } from "@/lib/payments";

export function InvoiceActions({ invoiceId, paidVia }: { invoiceId: string; paidVia: PaidVia }) {
  const router = useRouter();
  const [via, setVia] = useState<DeskPaidVia>(paidVia === "online" ? "cash" : paidVia);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [pending, start] = useTransition();

  function changeVia() {
    setError("");
    setMessage("");
    start(async () => {
      const result = await setInvoicePaidViaAction(invoiceId, via);
      if (result.error) setError(result.error);
      else {
        setMessage("Payment mode changed.");
        router.refresh();
      }
    });
  }

  function startVoid() {
    if (!reason.trim()) {
      setReasonError("Say why the bill is voided.");
      return;
    }
    setReasonError("");
    setVoiding(true);
  }

  return (
    <div className="card space-y-5 p-4">
      {paidVia !== "online" && (
        <div>
          <label htmlFor="change-via" className="label">
            Change payment mode
          </label>
          <div className="flex gap-2">
            <select
              id="change-via"
              className="field"
              value={via}
              onChange={(e) => setVia(e.target.value as DeskPaidVia)}
            >
              {deskPaidVias.map((mode) => (
                <option key={mode} value={mode}>
                  {paidViaText(mode)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost shrink-0"
              onClick={changeVia}
              disabled={pending || via === paidVia}
            >
              Save
            </button>
          </div>
        </div>
      )}
      <div>
        <label htmlFor="void-reason" className="label">
          Reason for voiding this bill
        </label>
        <input
          id="void-reason"
          className="field"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
        />
        <button type="button" className="btn mt-2 bg-nonveg text-white hover:brightness-95" onClick={startVoid}>
          Void bill
        </button>
        {reasonError && (
          <p className="mt-2 text-sm text-nonveg" role="alert">
            {reasonError}
          </p>
        )}
      </div>
      <p className="min-h-5 text-sm" aria-live="polite">
        {message && <span className="text-veg">{message}</span>}
        {error && (
          <span className="text-nonveg" role="alert">
            {error}
          </span>
        )}
      </p>
      {voiding && (
        <ConfirmDialog
          title="Void this bill?"
          confirmLabel="Void bill"
          onClose={() => setVoiding(false)}
          onConfirm={async () => {
            const result = await voidInvoiceAction(invoiceId, reason);
            if (!result.error) router.refresh();
            return result;
          }}
        >
          The bill number stays in the series, marked void. Refunds are made by hand.
        </ConfirmDialog>
      )}
    </div>
  );
}
