"use client";

import { useState } from "react";
import { formatPaise, orderLabel, placeName } from "@/lib/core";
import type { Order } from "@/lib/data";
import { staffPaymentText } from "@/lib/payments";
import { indiaTime } from "./format";
import { SettleDialog } from "./SettleDialog";

export type OpenOrder = Order & { table_id: string | null; tax_percent: number | null };
export type OpenGroup = { key: string; label: string; pickup: boolean; room: boolean; orders: OpenOrder[] };

/** A guest order the kitchen hasn't started: it may be a stray one, so it isn't added to the bill unless chosen. */
const notStarted = (order: OpenOrder) => order.source === "guest" && order.status === "placed";

/** Started orders are ticked. Orders not started yet are ticked only where nothing at the place has been started. */
function tickedAtFirst(order: OpenOrder, group: OpenGroup) {
  return !notStarted(order) || group.orders.every(notStarted);
}

export function OpenBills({ groups, canDiscount }: { groups: OpenGroup[]; canDiscount: boolean }) {
  const [chosen, setChosen] = useState<Map<string, boolean>>(new Map());
  const [settling, setSettling] = useState<string | null>(null);

  const isTicked = (order: OpenOrder, group: OpenGroup) => chosen.get(order.id) ?? tickedAtFirst(order, group);

  function toggle(order: OpenOrder, group: OpenGroup) {
    setChosen((current) => {
      const next = new Map(current);
      next.set(order.id, !(current.get(order.id) ?? tickedAtFirst(order, group)));
      return next;
    });
  }

  if (groups.length === 0) return <p className="text-sm text-muted">No open bills. Everything is paid.</p>;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((group) => {
        const selected = group.orders.filter((order) => isTicked(order, group));
        const place = placeName(group.label, group.pickup, group.room);
        return (
          <div key={group.key} className="card p-4">
            <h3 className="font-semibold">{place}</h3>
            <ul className="mt-2 divide-y divide-line">
              {group.orders.map((order) => (
                <li key={order.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                    <input
                      type="checkbox"
                      className="mt-1 size-5 shrink-0 accent-[var(--color-ink)]"
                      checked={isTicked(order, group)}
                      onChange={() => toggle(order, group)}
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="flex justify-between gap-2">
                        <span className="font-semibold">
                          {orderLabel(order.number)}{" "}
                          <span className="font-normal text-muted">{indiaTime(order.created_at)}</span>
                        </span>
                        <span className="font-semibold">{formatPaise(order.total_paise)}</span>
                      </span>
                      <span className="block text-muted">
                        {order.order_items.map((item) => `${item.quantity} x ${item.name}`).join(", ")}
                      </span>
                      <span className="block text-muted">{staffPaymentText(order).text}</span>
                      {notStarted(order) && (
                        <span className="block text-amber-800">Not started in the kitchen yet</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-ink mt-3 w-full"
              disabled={selected.length === 0}
              onClick={() => setSettling(group.key)}
            >
              Settle {selected.length} {selected.length === 1 ? "order" : "orders"}
            </button>
            {settling === group.key && (
              <SettleDialog
                place={place}
                orders={selected}
                canDiscount={canDiscount}
                onClose={() => setSettling(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
