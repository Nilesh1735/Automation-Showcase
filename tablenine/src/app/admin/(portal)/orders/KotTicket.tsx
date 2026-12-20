import type { Ref } from "react";
import { choiceLines, placeName } from "@/lib/core";
import type { Order } from "@/lib/data";

export type KotOrder = Pick<
  Order,
  "number" | "table_label" | "pickup" | "room" | "guest_name" | "note" | "source" | "created_at" | "order_items"
>;

const kotDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "2-digit",
  year: "numeric"
});
const kotTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** The order type line kitchens read first: Dine In, Pickup or Room Service, and where it goes. */
export function kotHeading(order: Pick<KotOrder, "table_label" | "pickup" | "room">) {
  const place = placeName(order.table_label, order.pickup, order.room);
  if (order.room) return `Room Service: ${place}`;
  return order.pickup ? `Pickup: ${place}` : `Dine In: ${place}`;
}

/** The KOT number, as on most POS tickets: the order number, three digits. */
export function kotNumber(number: number) {
  return String(number).padStart(3, "0");
}

export function kotItemCount(items: readonly { quantity: number }[]) {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

function Line() {
  return <hr className="my-1.5 border-0 border-t border-dashed border-ink" />;
}

/**
 * The kitchen ticket in the usual thermal printer layout: KOT, order type and place, KOT number with date and time,
 * then a Qty and Item list with the quantity first, the item count and the note. No prices. Copy 2 and later say REPRINT so the kitchen doesn't
 * cook twice. Printed through printReceipt, which sizes it to the roll.
 */
export function KotTicket({
  order,
  copy,
  printedAt,
  test = false,
  ref
}: {
  order: KotOrder;
  copy: number;
  printedAt: string;
  test?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const placed = new Date(order.created_at);
  return (
    <div ref={ref} data-receipt className="bg-white text-ink">
      {test && <p className="text-center text-sm font-bold">TEST PRINT</p>}
      {copy > 1 && <p className="text-center text-base font-bold">*** REPRINT {copy} ***</p>}
      <p className="text-center text-xl font-bold tracking-wide">KOT</p>
      <p className="text-center text-lg font-bold">{kotHeading(order)}</p>
      <Line />
      <div className="flex justify-between gap-2 text-sm">
        <span className="font-bold">KOT No: {kotNumber(order.number)}</span>
        <span>{kotDate.format(placed)}</span>
      </div>
      <div className="flex justify-between gap-2 text-sm">
        <span>{order.source === "staff" ? "By: Staff" : "By: Guest QR"}</span>
        <span>{kotTime.format(placed)}</span>
      </div>
      {order.guest_name && <p className="text-sm">Guest: {order.guest_name}</p>}
      <Line />
      <div className="flex gap-2 text-sm font-bold">
        <span className="w-8 shrink-0">Qty</span>
        <span>Item</span>
      </div>
      <Line />
      <ul>
        {order.order_items.map((item) => (
          <li key={item.id} className="py-0.5">
            <div className="flex items-start gap-2 text-base font-bold leading-snug">
              <span className="w-8 shrink-0 tabular-nums">{item.quantity}</span>
              <span className="min-w-0 break-words">{item.name}</span>
            </div>
            {choiceLines(item.choices).map((line) => (
              <p key={line} className="pl-10 text-sm">
                - {line}
              </p>
            ))}
          </li>
        ))}
      </ul>
      <Line />
      <div className="flex justify-between gap-2 text-sm font-bold">
        <span>Total items</span>
        <span className="tabular-nums">{kotItemCount(order.order_items)}</span>
      </div>
      {order.note && (
        <>
          <Line />
          <p className="break-words text-base font-bold">Note: {order.note}</p>
        </>
      )}
      <Line />
      <p className="text-center text-xs">Printed {kotTime.format(new Date(printedAt))}</p>
    </div>
  );
}
