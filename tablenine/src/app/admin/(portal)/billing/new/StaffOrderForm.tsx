"use client";

import { Minus, Plus, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Dialog } from "@/app/admin/(portal)/menu/Dialog";
import { createStaffOrderAction } from "@/app/admin/billing-actions";
import { VegMark } from "@/components/VegMark";
import {
  type CartChoice,
  type ChoiceGroup,
  cartLineKey,
  formatPaise,
  maxLineQuantity,
  maxLines,
  orderLabel,
  parseRupees,
  placeName,
  resolveChoices
} from "@/lib/core";

type MenuItem = {
  id: string;
  category_id: string;
  name: string;
  price_paise: number;
  veg: boolean;
  choices: ChoiceGroup[];
};
type Menu = { categories: { id: string; name: string }[]; items: MenuItem[] };
type Place = {
  id: string;
  label: string;
  pickup: boolean;
  room: boolean;
  stay: { id: string; table_id: string; guest_name: string } | null;
};
type Line = {
  key: string;
  item: MenuItem;
  choices: CartChoice[];
  summary: string;
  unit: number;
  quantity: number;
};
type Custom = { id: number; name: string; price: string; quantity: number };

const maxUnits = 200;
const walkIn = "walk-in";

function placeText(place: Place) {
  if (place.room) return `${placeName(place.label, false, true)}, ${place.stay ? place.stay.guest_name : "free"}`;
  return placeName(place.label, place.pickup);
}

export function StaffOrderForm({
  menu,
  places,
  initialPlace,
  canCustom
}: {
  menu: Menu;
  places: Place[];
  initialPlace: string;
  canCustom: boolean;
}) {
  const [placeId, setPlaceId] = useState(initialPlace);
  const [walkLabel, setWalkLabel] = useState("Takeaway");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [custom, setCustom] = useState<Custom[]>([]);
  const [guest, setGuest] = useState("");
  const [note, setNote] = useState("");
  const [payment, setPayment] = useState<"room" | "counter">("room");
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const place = places.find((item) => item.id === placeId);
  const roomStay = Boolean(place?.room && place.stay);
  const effectivePayment = roomStay ? payment : "counter";

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return menu.items.filter(
      (item) => (!category || item.category_id === category) && (!term || item.name.toLowerCase().includes(term))
    );
  }, [menu.items, search, category]);

  const units = lines.reduce((sum, line) => sum + line.quantity, 0) + custom.reduce((sum, c) => sum + c.quantity, 0);
  const customTotal = custom.reduce((sum, line) => sum + (parseRupees(line.price) ?? 0) * line.quantity, 0);
  const estimate = lines.reduce((sum, line) => sum + line.unit * line.quantity, 0) + customTotal;

  function addLine(item: MenuItem, picks: CartChoice[]) {
    const resolved = resolveChoices(item.choices, picks);
    if (!resolved) return;
    const key = cartLineKey(item.id, resolved);
    setError("");
    setLines((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing)
        return current.map((line) =>
          line.key === key ? { ...line, quantity: Math.min(line.quantity + 1, maxLineQuantity) } : line
        );
      if (current.length >= maxLines) return current;
      return [
        ...current,
        { key, item, choices: picks, summary: resolved.summary, unit: item.price_paise + resolved.extra, quantity: 1 }
      ];
    });
  }

  function step(key: string, by: number) {
    setLines((current) =>
      current
        .map((line) => (line.key === key ? { ...line, quantity: Math.min(line.quantity + by, maxLineQuantity) } : line))
        .filter((line) => line.quantity > 0)
    );
  }

  function quantityOf(itemId: string) {
    return lines.filter((line) => line.item.id === itemId).reduce((sum, line) => sum + line.quantity, 0);
  }

  function submit() {
    if (pending) return;
    setError("");
    if (!placeId) return setError("Choose where the order goes.");
    if (units > maxUnits) return setError(`An order can have up to ${maxUnits} items.`);
    const filled = custom.filter((line) => line.name.trim() || line.price.trim());
    start(async () => {
      const result = await createStaffOrderAction({
        place: placeId === walkIn ? { kind: "walk-in", label: walkLabel } : { kind: "place", tableId: placeId },
        cart: lines.map((line) => ({
          itemId: line.item.id,
          quantity: line.quantity,
          ...(line.choices.length > 0 ? { choices: line.choices } : {})
        })),
        custom: filled.map((line) => ({ name: line.name, price: line.price, quantity: line.quantity })),
        guestName: guest,
        note,
        payment: effectivePayment
      });
      if (result.error || !result.value) {
        setError(result.error || "We couldn't save the order. Please try again.");
        return;
      }
      setSent(result.value.number);
    });
  }

  function reset() {
    setLines([]);
    setCustom([]);
    setGuest("");
    setNote("");
    setSearch("");
    setCategory("");
    setPayment("room");
    setError("");
    setSent(null);
  }

  if (sent !== null) {
    return (
      <div className="card space-y-4 p-5" aria-live="polite">
        <p className="font-semibold">Order {orderLabel(sent)} sent to the kitchen.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/billing" className="btn btn-primary">
            Settle now
          </Link>
          <button type="button" className="btn btn-ghost" onClick={reset}>
            Take another order
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <div className="card space-y-3 p-4">
          <div>
            <label htmlFor="order-place" className="label">
              Place
            </label>
            <select id="order-place" className="field" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
              <option value="">Choose a place</option>
              {places.map((item) => (
                <option key={item.id} value={item.id}>
                  {placeText(item)}
                </option>
              ))}
              <option value={walkIn}>Walk-in or takeaway</option>
            </select>
          </div>
          {placeId === walkIn && (
            <div>
              <label htmlFor="order-walk" className="label">
                Name for this order
              </label>
              <input
                id="order-walk"
                className="field"
                value={walkLabel}
                maxLength={30}
                onChange={(e) => setWalkLabel(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="card space-y-3 p-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="menu-search" className="label">
                Search the menu
              </label>
              <input
                id="menu-search"
                type="search"
                className="field"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="menu-category" className="label">
                Category
              </label>
              <select
                id="menu-category"
                className="field"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All categories</option>
                {menu.categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {visible.length === 0 ? (
            <p className="text-sm text-muted">No dishes match.</p>
          ) : (
            <ul className="divide-y divide-line">
              {visible.map((item) => {
                const quantity = quantityOf(item.id);
                const simple = item.choices.length === 0;
                const simpleLine = simple ? lines.find((line) => line.item.id === item.id) : undefined;
                return (
                  <li key={item.id} className="flex min-h-14 items-center gap-3 py-2">
                    <VegMark veg={item.veg} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{item.name}</span>
                      <span className="block text-sm text-muted">{formatPaise(item.price_paise)}</span>
                    </span>
                    {simpleLine ? (
                      <Stepper
                        name={item.name}
                        quantity={simpleLine.quantity}
                        onStep={(by) => step(simpleLine.key, by)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => (simple ? addLine(item, []) : setChoosing(item))}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                        {quantity > 0 ? `Add (${quantity})` : "Add"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="card space-y-3 p-4">
          <h2 className="font-semibold">Order</h2>
          {lines.length === 0 && custom.length === 0 && <p className="text-sm text-muted">Nothing added yet.</p>}
          <ul className="divide-y divide-line">
            {lines.map((line) => (
              <li key={line.key} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium">{line.item.name}</span>
                  {line.summary && <span className="block text-xs text-muted">{line.summary}</span>}
                  <span className="block text-muted">{formatPaise(line.unit * line.quantity)}</span>
                </span>
                <Stepper name={line.item.name} quantity={line.quantity} onStep={(by) => step(line.key, by)} />
              </li>
            ))}
          </ul>

          {canCustom && (
            <div className="space-y-2">
              {custom.map((line) => (
                <div key={line.id} className="space-y-2 rounded-xl bg-soft p-2">
                  <div>
                    <label htmlFor={`custom-name-${line.id}`} className="label">
                      Charge name
                    </label>
                    <input
                      id={`custom-name-${line.id}`}
                      className="field"
                      value={line.name}
                      maxLength={80}
                      placeholder="Like Laundry"
                      onChange={(e) =>
                        setCustom((c) => c.map((x) => (x.id === line.id ? { ...x, name: e.target.value } : x)))
                      }
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label htmlFor={`custom-price-${line.id}`} className="label">
                        Price in rupees
                      </label>
                      <input
                        id={`custom-price-${line.id}`}
                        className="field"
                        inputMode="decimal"
                        value={line.price}
                        onChange={(e) =>
                          setCustom((c) => c.map((x) => (x.id === line.id ? { ...x, price: e.target.value } : x)))
                        }
                      />
                    </div>
                    <div className="w-20">
                      <label htmlFor={`custom-qty-${line.id}`} className="label">
                        Quantity
                      </label>
                      <input
                        id={`custom-qty-${line.id}`}
                        className="field"
                        type="number"
                        min={1}
                        max={maxLineQuantity}
                        value={line.quantity}
                        onChange={(e) =>
                          setCustom((c) =>
                            c.map((x) =>
                              x.id === line.id
                                ? {
                                    ...x,
                                    quantity: Math.max(1, Math.min(maxLineQuantity, Number(e.target.value) || 1))
                                  }
                                : x
                            )
                          )
                        }
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost size-11 shrink-0 px-0"
                      aria-label="Remove this charge"
                      onClick={() => setCustom((c) => c.filter((x) => x.id !== line.id))}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
              {custom.length < 10 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() =>
                    setCustom((c) => [...c, { id: Date.now() + c.length, name: "", price: "", quantity: 1 }])
                  }
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Add a charge
                </button>
              )}
            </div>
          )}

          <p className="flex justify-between border-t border-line pt-2 font-semibold">
            <span>Before tax</span>
            <span>{formatPaise(estimate)}</span>
          </p>
          <p className="text-xs text-muted">Tax is added on the bill.</p>
        </div>

        <div className="card space-y-3 p-4">
          <div>
            <label htmlFor="order-guest" className="label">
              Guest name (optional)
            </label>
            <input
              id="order-guest"
              className="field"
              value={guest}
              maxLength={60}
              onChange={(e) => setGuest(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="order-note" className="label">
              Note for the kitchen (optional)
            </label>
            <input
              id="order-note"
              className="field"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {roomStay && (
            <fieldset>
              <legend className="label">Payment</legend>
              {(
                [
                  ["room", "Add to room bill"],
                  ["counter", "Pay at the desk"]
                ] as const
              ).map(([value, text]) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="radio"
                    name="order-payment"
                    className="size-5 accent-[var(--color-ink)]"
                    checked={payment === value}
                    onChange={() => setPayment(value)}
                  />
                  <span className="text-sm font-medium">{text}</span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="min-h-5 text-sm text-nonveg" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={submit}
            disabled={pending || (lines.length === 0 && custom.length === 0)}
          >
            {pending ? "Sending…" : "Send to kitchen"}
          </button>
        </div>
      </div>

      {choosing && (
        <Chooser
          item={choosing}
          onClose={() => setChoosing(null)}
          onAdd={(picks) => {
            addLine(choosing, picks);
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}

function Stepper({ name, quantity, onStep }: { name: string; quantity: number; onStep: (by: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className="btn btn-ghost size-11 px-0"
        aria-label={`One less ${name}`}
        onClick={() => onStep(-1)}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <span className="w-6 text-center text-sm font-semibold" aria-live="polite">
        {quantity}
      </span>
      <button
        type="button"
        className="btn btn-ghost size-11 px-0"
        aria-label={`One more ${name}`}
        onClick={() => onStep(1)}
        disabled={quantity >= maxLineQuantity}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function Chooser({
  item,
  onAdd,
  onClose
}: {
  item: MenuItem;
  onAdd: (picks: CartChoice[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const picks = item.choices.flatMap((group, index) =>
    (picked[index] ?? []).map((option) => ({ group: group.name, option }))
  );
  const resolved = resolveChoices(item.choices, picks);

  function toggle(index: number, group: ChoiceGroup, option: string) {
    setPicked((current) => {
      const now = current[index] ?? [];
      if (group.pick === "one") return { ...current, [index]: [option] };
      return { ...current, [index]: now.includes(option) ? now.filter((o) => o !== option) : [...now, option] };
    });
  }

  return (
    <Dialog title={item.name} onClose={onClose}>
      <div className="mt-3 space-y-4">
        {item.choices.map((group, index) => (
          <fieldset key={group.name}>
            <legend className="label">
              {group.name}
              <span className="font-normal text-muted">
                {group.required ? ", required" : ", optional"}
                {group.pick === "any" ? ", pick any" : ""}
              </span>
            </legend>
            {!group.required && group.pick === "one" && (picked[index] ?? []).length > 0 && (
              <button
                type="button"
                className="mb-1 min-h-11 text-sm text-muted underline"
                onClick={() => setPicked((current) => ({ ...current, [index]: [] }))}
              >
                Clear {group.name}
              </button>
            )}
            {group.options.map((option) => (
              <label key={option.name} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type={group.pick === "one" ? "radio" : "checkbox"}
                  name={`choice-${index}`}
                  className="size-5 accent-[var(--color-ink)]"
                  checked={(picked[index] ?? []).includes(option.name)}
                  onChange={() => toggle(index, group, option.name)}
                />
                <span className="flex-1 text-sm font-medium">{option.name}</span>
                {option.price_paise > 0 && (
                  <span className="text-sm text-muted">+{formatPaise(option.price_paise)}</span>
                )}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-ink" disabled={!resolved} onClick={() => onAdd(picks)}>
          {resolved ? `Add, ${formatPaise(item.price_paise + resolved.extra)}` : "Choose the required options"}
        </button>
      </div>
    </Dialog>
  );
}
