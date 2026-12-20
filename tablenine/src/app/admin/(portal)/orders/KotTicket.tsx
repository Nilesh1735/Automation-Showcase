import type { Ref } from "react";
import { choiceLines, orderLabel, placeName } from "@/lib/core";
import type { Order } from "@/lib/data";
import { billDateTime } from "@/lib/payments";

export type KotOrder = Pick<
  Order,
  "number" | "table_label" | "pickup" | "room" | "guest_name" | "note" | "source" | "created_at" | "order_items"
>;

/** Where the food goes, as the kitchen calls it. */
function kotPlace(order: KotOrder) {
  const place = placeName(order.table_label, order.pickup, order.room);
  if (order.room) return `${place}, room service`;
  return order.pickup ? `${place}, pickup` : `${place}, dine-in`;
}

/**
 * The kitchen ticket: order number, place, time and what to cook, with no prices. Printed through printReceipt, which
 * sizes it to the roll; copy 2 and later say REPRINT so the kitchen doesn't cook twice.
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
  return (
    <div ref={ref} data-receipt className="bg-white text-ink">
      {test && <p className="text-center text-sm font-bold">TEST PRINT</p>}
      {copy > 1 && <p className="text-center text-base font-bold">REPRINT {copy}</p>}
      <p className="text-center text-sm font-semibold tracking-wide">KOT</p>
      <p className="text-center text-3xl font-bold leading-tight">{orderLabel(order.number)}</p>
      <p className="mt-1 text-center text-lg font-bold">{kotPlace(order)}</p>
      <p className="text-center text-sm">Ordered {billDateTime(order.created_at)}</p>
      {order.guest_name && <p className="text-center text-sm">Guest: {order.guest_name}</p>}
      {order.source === "staff" && <p className="text-center text-sm">Taken by staff</p>}

      <ul className="mt-2 border-y border-dashed border-ink py-2">
        {order.order_items.map((item) => (
          <li key={item.id} className="flex gap-2 py-0.5 text-lg font-bold leading-snug">
            <span className="shrink-0 tabular-nums">{item.quantity} x</span>
            <span className="min-w-0 break-words">
              {item.name}
              {choiceLines(item.choices).map((line) => (
                <span key={line} className="block text-sm font-semibold">
                  {line}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>

      {order.note && <p className="mt-2 break-words text-base font-bold">Note: {order.note}</p>}
      <p className="mt-2 text-center text-xs">Printed {billDateTime(printedAt)}</p>
    </div>
  );
}
