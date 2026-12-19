"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { maxNights, maxRoomRatePaise, roomCharges, type SettleOrder, settleTotals } from "@/lib/billing";
import { formatPaise, parseRupees } from "@/lib/core";
import { deskPaidVias, paidViaText } from "@/lib/payments";
import { checkOutAction } from "../../../room-actions";
import { ConfirmDialog } from "../../menu/ConfirmDialog";

const nightsText = (nights: number) => `${nights} ${nights === 1 ? "night" : "nights"}`;

export function CheckOutForm({
  stayId,
  roomName,
  orders,
  nights,
  ratePaise,
  roomTaxPercent,
  taxLabel,
  canManage
}: {
  stayId: string;
  roomName: string;
  orders: SettleOrder[];
  /** Nights so far and the price set at check-in; managers may change both here. */
  nights: number;
  ratePaise: number;
  roomTaxPercent: number;
  taxLabel: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [via, setVia] = useState<(typeof deskPaidVias)[number]>("cash");
  const [discount, setDiscount] = useState("");
  const [nightsInput, setNightsInput] = useState(String(nights));
  const [rateInput, setRateInput] = useState(String(ratePaise / 100));
  const [confirming, setConfirming] = useState(false);

  const nightsValue = /^\d{1,3}$/.test(nightsInput.trim()) ? Number(nightsInput.trim()) : 0;
  const rateValue = parseRupees(rateInput);
  const room =
    nightsValue >= 1 && nightsValue <= maxNights && rateValue !== null && rateValue <= maxRoomRatePaise
      ? roomCharges(nightsValue, rateValue, roomTaxPercent)
      : null;
  const discountPaise = discount.trim() === "" ? 0 : parseRupees(discount);
  const food = discountPaise === null ? null : orders.length === 0 ? undefined : settleTotals(orders, discountPaise);

  const error =
    nightsValue < 1 || nightsValue > maxNights
      ? "Enter the nights stayed, from 1 to 365."
      : !room
        ? "Enter the room price per night in rupees, from 0 to 1,00,000."
        : food === null
          ? "Enter the discount in rupees, like 100 or 99.50."
          : food?.ok === false
            ? food.error
            : "";
  const total = room && food !== null && food?.ok !== false ? room.total + (food?.total ?? 0) : null;

  return (
    <div className="card space-y-4 p-4">
      <section aria-labelledby="room-charge">
        <h2 id="room-charge" className="text-sm font-medium">
          Room
        </h2>
        {canManage ? (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="nights" className="text-xs text-muted">
                Nights
              </label>
              <input
                id="nights"
                className="field mt-1"
                inputMode="numeric"
                value={nightsInput}
                onChange={(event) => setNightsInput(event.target.value)}
                autoComplete="off"
              />
            </div>
            <div>
              <label htmlFor="rate" className="text-xs text-muted">
                Price per night (₹)
              </label>
              <input
                id="rate"
                className="field mt-1"
                inputMode="decimal"
                value={rateInput}
                onChange={(event) => setRateInput(event.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
        ) : (
          <p className="mt-1 text-sm">
            {ratePaise > 0 ? `${nightsText(nights)} x ${formatPaise(ratePaise)}` : "Not on this bill"}
          </p>
        )}
      </section>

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
            Discount on food in rupees (optional)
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
        {error ? (
          <p className="text-sm text-nonveg" role="alert">
            {error}
          </p>
        ) : (
          <dl className="space-y-1 text-sm">
            {food?.ok && (
              <>
                <Row label="Food" value={formatPaise(food.subtotal)} />
                {food.discount > 0 && <Row label="Discount on food" value={`-${formatPaise(food.discount)}`} />}
                <Row label={`${taxLabel} on food`} value={formatPaise(food.tax)} />
              </>
            )}
            {room && room.charge > 0 && (
              <>
                <Row
                  label={`Room, ${nightsText(room.nights)} x ${formatPaise(room.rate)}`}
                  value={formatPaise(room.charge)}
                />
                <Row label={`${taxLabel} on room (${roomTaxPercent}%)`} value={formatPaise(room.tax)} />
              </>
            )}
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
              <dt>To pay</dt>
              <dd>{formatPaise(total ?? 0)}</dd>
            </div>
          </dl>
        )}
      </div>

      <button
        type="button"
        className="btn btn-primary min-h-12 w-full"
        disabled={Boolean(error)}
        onClick={() => setConfirming(true)}
      >
        {total === 0 ? "Check out (nothing to pay)" : "Check out"}
      </button>

      {confirming && (
        <ConfirmDialog
          title={`Check out ${roomName}?`}
          confirmLabel="Check out"
          danger={false}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const result = await checkOutAction(stayId, via, discount, nightsInput, rateInput);
            if (result.error) return { error: result.error };
            router.push(result.value?.invoiceId ? `/admin/billing/${result.value.invoiceId}` : "/admin/rooms");
            router.refresh();
            return { error: "" };
          }}
        >
          {total ? `The guest pays ${formatPaise(total)} by ${paidViaText(via)}. ` : ""}The room bill is closed and the
          PIN stops working.
        </ConfirmDialog>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
