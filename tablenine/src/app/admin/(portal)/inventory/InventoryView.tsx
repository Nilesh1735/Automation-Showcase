"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { StockItem, StockMove } from "@/lib/admin-data";
import { isLowStock, type StockUnit, stockAmount, stockUnits, unitNames } from "@/lib/stock";
import { recordStockAction, saveStockItemAction } from "../../stock-actions";
import { Dialog } from "../menu/Dialog";

type Reason = "purchase" | "waste" | "count";

type DialogState = { kind: "record"; item: StockItem; reason: Reason } | { kind: "item"; item?: StockItem };

const reasonNames: Record<StockMove["reason"], string> = {
  order: "Order",
  purchase: "Purchase",
  waste: "Wastage",
  count: "Count"
};

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit"
});

export function InventoryView({ items, log }: { items: StockItem[]; log: StockMove[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [lowOnly, setLowOnly] = useState(false);
  const [notice, setNotice] = useState("");

  const names = new Map(items.map((item) => [item.id, item]));
  const shown = (lowOnly ? items.filter((item) => item.active && isLowStock(item)) : items).toSorted(
    (a, b) => Number(b.active) - Number(a.active)
  );
  const close = () => setDialog(null);
  const done = (message: string) => {
    setNotice(message);
    close();
    router.refresh();
  };

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={lowOnly}
            onChange={(event) => setLowOnly(event.target.checked)}
          />
          Low stock only
        </label>
        <button type="button" className="btn btn-ink" onClick={() => setDialog({ kind: "item" })}>
          <Plus className="size-4" aria-hidden="true" />
          Add stock item
        </button>
      </div>

      <p className="min-h-5 text-sm text-muted" aria-live="polite">
        {notice}
      </p>

      {items.length === 0 ? (
        <p className="card p-6 text-center text-sm text-muted">
          No stock items yet. Add ingredients like milk or paneer, then add them to dishes on the Menu page.
        </p>
      ) : shown.length === 0 ? (
        <p className="card p-6 text-center text-sm text-muted">Nothing is low on stock.</p>
      ) : (
        <ul className="card divide-y divide-line">
          {shown.map((item) => (
            <li
              key={item.id}
              className={`flex flex-col gap-3 p-4 lg:flex-row lg:items-center ${item.active ? "" : "opacity-60"}`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">{item.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className={`font-semibold ${item.on_hand < 0 ? "text-nonveg" : ""}`}>
                    {stockAmount(item.on_hand, item.unit)}
                  </span>
                  {item.active && isLowStock(item) && <span className="chip">Low</span>}
                  {item.mark_sold_out && <span className="chip">Sold out when empty</span>}
                  {!item.active && <span className="chip">Not tracked</span>}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["purchase", "waste", "count"] as const).map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className="btn btn-ghost btn-small min-h-11"
                    onClick={() => setDialog({ kind: "record", item, reason })}
                    aria-label={`${reasonNames[reason]} for ${item.name}`}
                  >
                    {reasonNames[reason]}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-ghost btn-small min-h-11"
                  onClick={() => setDialog({ kind: "item", item })}
                  aria-label={`Edit ${item.name}`}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  Edit
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="recent-changes">
        <h2 id="recent-changes" className="text-lg font-semibold">
          Recent changes
        </h2>
        {log.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No changes yet.</p>
        ) : (
          <div className="card mt-2 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="border-b border-line text-muted">
                <tr>
                  <th scope="col" className="p-3 font-medium">
                    Time
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Item
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Change
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Reason
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Note
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {log.map((move) => {
                  const item = names.get(move.stock_item_id);
                  const sign = move.change > 0 ? "+" : "";
                  return (
                    <tr key={move.id}>
                      <td className="whitespace-nowrap p-3">{timeFormat.format(new Date(move.created_at))}</td>
                      <td className="p-3">{item?.name ?? "Removed item"}</td>
                      <td className="whitespace-nowrap p-3 font-medium">
                        {sign}
                        {item ? stockAmount(move.change, item.unit) : String(move.change)}
                      </td>
                      <td className="p-3">{reasonNames[move.reason]}</td>
                      <td className="p-3 text-muted">{move.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {dialog?.kind === "record" && (
        <RecordDialog item={dialog.item} reason={dialog.reason} onClose={close} onDone={done} />
      )}
      {dialog?.kind === "item" && <ItemDialog item={dialog.item} onClose={close} onDone={done} />}
    </div>
  );
}

const recordText: Record<Reason, { title: string; label: string; hint: string; button: string }> = {
  purchase: {
    title: "Record a purchase",
    label: "Amount bought",
    hint: "This is added to what you have.",
    button: "Add to stock"
  },
  waste: {
    title: "Record wastage",
    label: "Amount wasted",
    hint: "This is taken away from what you have.",
    button: "Take from stock"
  },
  count: {
    title: "Count stock",
    label: "Amount counted",
    hint: "Enter what you counted. Stock is set to this amount.",
    button: "Set stock"
  }
};

function RecordDialog({
  item,
  reason,
  onClose,
  onDone
}: {
  item: StockItem;
  reason: Reason;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const text = recordText[reason];
  const [amount, setAmount] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    start(async () => {
      const result = await recordStockAction({ itemId: item.id, reason, amount, cost, note });
      if (result.error) setError(result.error);
      else onDone(`${item.name} is now ${stockAmount(result.value?.onHand ?? 0, item.unit)}.`);
    });
  }

  return (
    <Dialog title={`${text.title}: ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <p className="text-sm text-muted">Now: {stockAmount(item.on_hand, item.unit)}</p>
        <div>
          <label htmlFor="stock-amount" className="label">
            {text.label} ({item.unit})
          </label>
          <input
            id="stock-amount"
            className="field"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-describedby="stock-amount-hint"
            autoComplete="off"
            required
          />
          <p id="stock-amount-hint" className="mt-1 text-sm text-muted">
            {text.hint}
          </p>
        </div>
        {reason === "purchase" && (
          <div>
            <label htmlFor="stock-cost" className="label">
              Cost in rupees (optional)
            </label>
            <input
              id="stock-cost"
              className="field"
              inputMode="decimal"
              value={cost}
              onChange={(event) => setCost(event.target.value)}
              autoComplete="off"
            />
          </div>
        )}
        <div>
          <label htmlFor="stock-note" className="label">
            Note (optional)
          </label>
          <input
            id="stock-note"
            className="field"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
            autoComplete="off"
          />
        </div>
        <p className="text-sm text-nonveg empty:hidden" role="alert">
          {error}
        </p>
        <FormButtons pending={pending} onClose={onClose} label={text.button} />
      </form>
    </Dialog>
  );
}

function ItemDialog({
  item,
  onClose,
  onDone
}: {
  item?: StockItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState<StockUnit>(item?.unit ?? "kg");
  const [reorderLevel, setReorderLevel] = useState(item ? String(item.reorder_level) : "");
  const [markSoldOut, setMarkSoldOut] = useState(item?.mark_sold_out ?? false);
  const [active, setActive] = useState(item?.active ?? true);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    start(async () => {
      const result = await saveStockItemAction({ id: item?.id, name, unit, reorderLevel, markSoldOut, active });
      if (result.error) setError(result.error);
      else onDone(item ? `${name.trim()} saved.` : `${name.trim()} added.`);
    });
  }

  return (
    <Dialog title={item ? `Edit ${item.name}` : "Add a stock item"} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="stock-name" className="label">
            Name
          </label>
          <input
            id="stock-name"
            className="field"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            placeholder="For example, Milk"
            autoComplete="off"
            required
          />
        </div>
        <div>
          <label htmlFor="stock-unit" className="label">
            Unit
          </label>
          <select
            id="stock-unit"
            className="field"
            value={unit}
            onChange={(event) => setUnit(event.target.value as StockUnit)}
            aria-describedby={item ? "stock-unit-hint" : undefined}
          >
            {stockUnits.map((value) => (
              <option key={value} value={value}>
                {unitNames[value]}
              </option>
            ))}
          </select>
          {item && (
            <p id="stock-unit-hint" className="mt-1 text-sm text-muted">
              Changing the unit does not convert the amounts already saved.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="stock-reorder" className="label">
            Low stock level ({unit})
          </label>
          <input
            id="stock-reorder"
            className="field"
            inputMode="decimal"
            value={reorderLevel}
            onChange={(event) => setReorderLevel(event.target.value)}
            placeholder="0"
            aria-describedby="stock-reorder-hint"
            autoComplete="off"
          />
          <p id="stock-reorder-hint" className="mt-1 text-sm text-muted">
            It shows as Low when stock is at or below this.
          </p>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={markSoldOut}
            onChange={(event) => setMarkSoldOut(event.target.checked)}
          />
          Mark dishes sold out when this runs out
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
          Track this item
        </label>
        <p className="text-sm text-nonveg empty:hidden" role="alert">
          {error}
        </p>
        <FormButtons pending={pending} onClose={onClose} label={item ? "Save item" : "Add item"} />
      </form>
    </Dialog>
  );
}

function FormButtons({ pending, onClose, label }: { pending: boolean; onClose: () => void; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn btn-ink" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
    </div>
  );
}
