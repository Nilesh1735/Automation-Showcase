"use client";

import {
  Banknote,
  BedDouble,
  Check,
  ChevronLeft,
  CreditCard,
  Gift,
  Minus,
  Plus,
  QrCode,
  ShoppingBag,
  X
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition
} from "react";
import { DishImage } from "@/components/DishImage";
import { type TurnstileConfig, useTurnstile } from "@/components/Turnstile";
import { VegMark } from "@/components/VegMark";
import {
  type CartChoice,
  cartLineKey,
  formatPaise,
  maxOrderUnits,
  orderTotals,
  orderUnitsText,
  placeName,
  resolveChoices
} from "@/lib/core";
import type { Category, MenuItem, Settings } from "@/lib/data";
import { currentSpot } from "@/lib/guest-location";
import { dinerMessage } from "@/lib/messages";
import { type PaymentMethod, paymentChoices } from "@/lib/payments";
import { type GuestSpot, venuePoint } from "@/lib/venue";
import {
  confirmPaymentAction,
  placeOrderAction,
  requestCodeAction,
  switchToCounterAction,
  verifyCodeAction,
  verifyRoomPinAction
} from "./actions";

type Props = {
  tableCode: string;
  tableLabel: string;
  /** A pickup point at the counter rather than a table: the guest collects the order. */
  pickup: boolean;
  /** A hotel room: the guest pays now or adds the order to the room bill. */
  room?: boolean;
  settings: Settings;
  categories: Category[];
  items: MenuItem[];
  phoneCheck: boolean;
  demo: boolean;
  /** Cloudflare Turnstile on "Send code" and "Place order", when it is set up. */
  turnstile?: TurnstileConfig;
};

type CartEntry = { itemId: string; quantity: number; choices: CartChoice[] };
/** One entry per dish and set of choices, keyed by cartLineKey. */
type Cart = Record<string, CartEntry>;
type Line = { key: string; item: MenuItem; quantity: number; choices: CartChoice[]; summary: string; unit: number };

type SavedCart = { cart: Cart; soldOut: string[]; changed: string[]; gone: boolean };

/**
 * A cart saved in this tab, checked against today's menu. Older saves (dish id → quantity) still load. Dishes that
 * sold out, left the menu or whose choices changed are taken out and listed, so the guest can be told.
 */
function readSavedCart(saved: unknown, byId: Map<string, MenuItem>): SavedCart {
  const result: SavedCart = { cart: {}, soldOut: [], changed: [], gone: false };
  if (!saved || typeof saved !== "object") return result;
  const note = (list: string[], name: string) => {
    if (!list.includes(name)) list.push(name);
  };
  let units = 0;
  for (const [key, value] of Object.entries(saved)) {
    const entry: CartEntry | null =
      typeof value === "number"
        ? { itemId: key, quantity: value, choices: [] }
        : value && typeof value === "object"
          ? (value as CartEntry)
          : null;
    const item = entry ? byId.get(String(entry.itemId)) : undefined;
    const quantity = Math.min(maxOrderUnits - units, Math.floor(Number(entry?.quantity)));
    if (!entry || !(quantity > 0)) continue;
    if (!item) {
      result.gone = true;
      continue;
    }
    if (!item.available) {
      note(result.soldOut, item.name);
      continue;
    }
    const choices = Array.isArray(entry.choices)
      ? entry.choices.filter(
          (choice): choice is CartChoice =>
            Boolean(choice) && typeof choice.group === "string" && typeof choice.option === "string"
        )
      : [];
    const resolved =
      Array.isArray(entry.choices) && choices.length === entry.choices.length
        ? resolveChoices(item.choices, choices)
        : null;
    if (!resolved) {
      note(result.changed, item.name);
      continue;
    }
    result.cart[cartLineKey(item.id, resolved)] = { itemId: item.id, quantity, choices };
    units += quantity;
  }
  return result;
}

/** How many more units fit in the order. */
const roomIn = (cart: Cart) => maxOrderUnits - Object.values(cart).reduce((sum, entry) => sum + entry.quantity, 0);

const listNames = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** What the guest is told when their saved order lost items since they last opened the menu. */
function savedCartNotice({ soldOut, changed, gone }: SavedCart) {
  const parts: string[] = [];
  if (changed.length > 0)
    parts.push(
      `The options for ${listNames(changed)} changed, so we took ${changed.length === 1 ? "it" : "them"} out. Please add ${changed.length === 1 ? "it" : "them"} again.`
    );
  if (soldOut.length > 0)
    parts.push(`${listNames(soldOut)} sold out, so we took ${soldOut.length === 1 ? "it" : "them"} out.`);
  if (gone) parts.push("Something you chose is no longer on the menu, so we took it out.");
  return parts.length > 0 ? `Your order has changed. ${parts.join(" ")}` : "";
}
type CheckState =
  | { step: "number"; error: string }
  | { step: "code"; phone: string; demoCode?: string; error: string }
  | { step: "checked"; phone: string; proof: string; returning: boolean };

type CheckoutParams = {
  keyId: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  name: string;
  color: string;
  contact: string;
};
type PendingPayment = { orderId: string; token: string; path: string; checkout: CheckoutParams };
type RazorpayResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (event: string, handler: () => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadRazorpay() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.append(script);
  });
}

function Stepper({
  name,
  quantity,
  max,
  onChange
}: {
  name: string;
  quantity: number;
  max: number;
  onChange: (next: number) => void;
}) {
  if (quantity === 0) {
    return (
      <button
        type="button"
        className="btn btn-ghost btn-small min-w-20 border-accent bg-white text-accent"
        onClick={() => onChange(1)}
        disabled={max < 1}
      >
        Add<span className="sr-only"> {name}</span>
      </button>
    );
  }
  return (
    <div className="flex items-center rounded-full bg-accent text-on-accent">
      <button
        type="button"
        className="grid size-11 cursor-pointer place-items-center rounded-full"
        aria-label={`One less ${name}`}
        onClick={() => onChange(quantity - 1)}
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <output className="min-w-5 text-center text-sm font-semibold tabular-nums" aria-label={`${name} in your order`}>
        {quantity}
      </output>
      <button
        type="button"
        className="grid size-11 cursor-pointer place-items-center rounded-full disabled:opacity-50"
        aria-label={`One more ${name}`}
        onClick={() => onChange(quantity + 1)}
        disabled={quantity >= max}
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function Ordering({
  tableCode,
  tableLabel,
  pickup,
  room: isRoom = false,
  settings,
  categories,
  items,
  phoneCheck,
  demo,
  turnstile = null
}: Props) {
  const router = useRouter();
  const storageKey = `tablenine:cart:${tableCode}`;
  const place = placeName(tableLabel, pickup, isRoom);
  const [cart, setCart] = useState<Cart>({});
  const [vegOnly, setVegOnly] = useState(false);
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [cartNotice, setCartNotice] = useState("");
  const cartButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const [activeCategory, setActiveCategory] = useState(categories[0]?.id ?? "");
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  useEffect(() => {
    try {
      const saved = readSavedCart(JSON.parse(sessionStorage.getItem(storageKey) ?? "{}"), byId);
      setCart(saved.cart);
      const notice = savedCartNotice(saved);
      if (notice) setCartNotice(notice);
    } catch {
      // A damaged saved cart starts empty.
    }
    setHydrated(true);
  }, [storageKey, byId]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      // Private modes may block storage; the cart still works on this page.
    }
  }, [cart, hydrated, storageKey]);

  useEffect(() => {
    if (wasOpen.current && !open) cartButton.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const closeCheckout = useCallback(() => setOpen(false), []);

  /** Sets a cart line's quantity, within the order's limit; 0 removes it. */
  const change = (key: string, quantity: number) => {
    setCart((current) => {
      const entry = current[key];
      const next = { ...current };
      if (quantity <= 0) delete next[key];
      else if (entry) next[key] = { ...entry, quantity: Math.min(quantity, entry.quantity + roomIn(current)) };
      return next;
    });
  };

  /** Adds a dish with these choices, joining the line that already has the same choices. */
  const add = (item: MenuItem, choices: CartChoice[], quantity: number) => {
    const resolved = resolveChoices(item.choices, choices);
    if (!resolved) return;
    const key = cartLineKey(item.id, resolved);
    setCart((current) => {
      const adding = Math.min(quantity, roomIn(current));
      if (adding <= 0) return current;
      return {
        ...current,
        [key]: { itemId: item.id, choices, quantity: (current[key]?.quantity ?? 0) + adding }
      };
    });
  };

  const lines: Line[] = [];
  for (const [key, entry] of Object.entries(cart)) {
    const item = byId.get(entry.itemId);
    const resolved = item?.available ? resolveChoices(item.choices, entry.choices) : null;
    if (!item || !resolved) continue;
    lines.push({
      key,
      item,
      quantity: entry.quantity,
      choices: entry.choices,
      summary: resolved.summary,
      unit: item.price_paise + resolved.extra
    });
  }
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const room = maxOrderUnits - count;
  const subtotal = lines.reduce((sum, line) => sum + line.unit * line.quantity, 0);
  const countOf = (itemId: string) =>
    lines.filter((line) => line.item.id === itemId).reduce((sum, line) => sum + line.quantity, 0);

  const sections = categories
    .map((category) => ({
      category,
      items: items.filter((item) => item.category_id === category.id && (!vegOnly || item.veg))
    }))
    .filter((section) => section.items.length > 0);

  const sectionKey = sections.map((section) => section.category.id).join("|");

  useEffect(() => {
    if (!sectionKey) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const id = visible[0]?.target.getAttribute("data-category");
        if (id) setActiveCategory(id);
      },
      { rootMargin: "-120px 0px -60% 0px" }
    );
    for (const element of document.querySelectorAll("[data-category]")) observer.observe(element);
    return () => observer.disconnect();
  }, [sectionKey]);

  return (
    <div className="mx-auto min-h-dvh max-w-2xl pb-32">
      <div inert={open || choosing !== null}>
        <header className="px-4 pt-6 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{settings.restaurant_name}</h1>
              {settings.tagline && <p className="mt-1 text-[15px] text-muted">{settings.tagline}</p>}
            </div>
            <span className="chip shrink-0 border-accent/30 bg-accent/10 py-1 text-[13px]">{place}</span>
          </div>
          <WelcomeCard
            settings={settings}
            tableLabel={tableLabel}
            pickup={pickup}
            room={isRoom}
            showOffer={phoneCheck && settings.welcome_offer_enabled}
          />
          {demo && (
            <p className="mt-3 rounded-xl bg-soft px-3 py-2 text-[13px] text-muted">
              The prices here are examples. Orders go to TableNine's own kitchen screen, not a real restaurant or cafe.
            </p>
          )}
          {!settings.accepting_orders && (
            <p
              className="mt-3 rounded-xl border border-nonveg/30 bg-nonveg/5 px-3 py-2 text-sm text-nonveg"
              role="status"
            >
              {isRoom
                ? "Room service isn't taking orders right now. You can still browse the menu."
                : "The kitchen isn't taking orders right now. You can still browse the menu."}
            </p>
          )}
          {cartNotice && (
            <div
              className="mt-3 flex items-start gap-2 rounded-xl border border-line bg-soft py-2 pr-1 pl-3 text-sm"
              role="status"
            >
              <p className="flex-1 py-1">{cartNotice}</p>
              <button
                type="button"
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white"
                aria-label="Dismiss"
                onClick={() => setCartNotice("")}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          )}
        </header>

        <nav
          className="sticky top-0 z-10 flex items-center gap-2 overflow-x-auto border-b border-line bg-white/95 px-4 py-2.5 backdrop-blur [scrollbar-width:none]"
          aria-label="Menu sections"
        >
          <label className="chip min-h-11 shrink-0 cursor-pointer gap-2 bg-white px-3 text-[13px] has-[:checked]:border-veg has-[:checked]:bg-veg/10">
            <input
              type="checkbox"
              className="size-4 accent-[var(--color-veg)]"
              checked={vegOnly}
              onChange={(event) => setVegOnly(event.target.checked)}
            />
            Veg only
          </label>
          {sections.map(({ category }) => (
            <a
              key={category.id}
              href={`#c-${category.id}`}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                activeCategory === category.id ? "bg-ink text-white" : "text-muted hover:text-ink"
              }`}
              aria-current={activeCategory === category.id ? "true" : undefined}
            >
              {category.name}
            </a>
          ))}
        </nav>

        <main className="px-4">
          {sections.length === 0 && <p className="mt-10 text-center text-muted">Nothing here yet.</p>}
          {sections.map(({ category, items: dishes }) => (
            <section
              key={category.id}
              id={`c-${category.id}`}
              data-category={category.id}
              className="scroll-mt-16 pt-6"
              aria-labelledby={`h-${category.id}`}
            >
              <h2 id={`h-${category.id}`} className="text-lg font-semibold tracking-tight">
                {category.name}
              </h2>
              <ul className="mt-1 divide-y divide-line">
                {dishes.map((item) => (
                  <li key={item.id} className={`flex gap-4 py-4 ${item.available ? "" : "opacity-55"}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <VegMark veg={item.veg} />
                        <h3 className="font-semibold leading-snug">{item.name}</h3>
                      </div>
                      <p className="mt-1 text-[15px] font-medium tabular-nums">{formatPaise(item.price_paise)}</p>
                      {item.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{item.description}</p>}
                      {item.choices.length > 0 && (
                        <p className="mt-1 text-[13px] text-muted">
                          Choose {item.choices.map((group) => group.name.toLowerCase()).join(", ")}
                        </p>
                      )}
                    </div>
                    <div className={`flex shrink-0 ${item.image_url ? "w-28 flex-col items-center" : "items-center"}`}>
                      {item.image_url && (
                        <DishImage
                          src={item.image_url}
                          size={112}
                          className="size-28 rounded-2xl object-cover ring-1 ring-black/5"
                        />
                      )}
                      <div className={item.image_url ? "relative -mt-5" : undefined}>
                        {item.available ? (
                          settings.accepting_orders &&
                          (item.choices.length > 0 ? (
                            <ChooseButton name={item.name} added={countOf(item.id)} onClick={() => setChoosing(item)} />
                          ) : (
                            <Stepper
                              name={item.name}
                              quantity={cart[item.id]?.quantity ?? 0}
                              max={(cart[item.id]?.quantity ?? 0) + room}
                              onChange={(next) =>
                                cart[item.id] ? change(item.id, next) : next > 0 && add(item, [], next)
                              }
                            />
                          ))
                        ) : (
                          <span className="chip bg-white">Sold out</span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </main>

        <p className="mt-10 pb-4 text-center text-xs text-muted">Powered by TableNine</p>
      </div>

      {count > 0 && !open && (
        <div className="fixed inset-x-0 bottom-0 z-20 p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {room <= 0 && (
            <p className="mx-auto mb-2 max-w-2xl rounded-xl bg-white px-3 py-2 text-sm shadow-md ring-1 ring-line">
              {orderUnitsText}
            </p>
          )}
          <button
            ref={cartButton}
            type="button"
            aria-label={`View order: ${count} ${count === 1 ? "item" : "items"}, ${formatPaise(subtotal)}`}
            className="btn btn-primary mx-auto flex h-14 w-full max-w-2xl justify-between rounded-2xl px-5 shadow-lg shadow-black/15"
            onClick={() => setOpen(true)}
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="size-5" aria-hidden />
              {count} {count === 1 ? "item" : "items"}
            </span>
            <span className="flex items-center gap-2 tabular-nums">
              {formatPaise(subtotal)} <span className="font-normal">View order</span>
            </span>
          </button>
        </div>
      )}

      {choosing && (
        <ChoiceSheet
          item={choosing}
          room={room}
          onAdd={(choices, quantity) => {
            add(choosing, choices, quantity);
            setChoosing(null);
          }}
          onClose={() => setChoosing(null)}
        />
      )}

      {open && (
        <Checkout
          tableCode={tableCode}
          place={place}
          pickup={pickup}
          room={isRoom}
          settings={settings}
          lines={lines}
          subtotal={subtotal}
          phoneCheck={phoneCheck}
          offerSignup={!demo}
          turnstile={turnstile}
          onChange={change}
          onClose={closeCheckout}
          onPlaced={(path) => {
            try {
              sessionStorage.removeItem(storageKey);
            } catch {
              // Nothing to clear.
            }
            router.push(path);
          }}
        />
      )}
    </div>
  );
}

function ChooseButton({ name, added, onClick }: { name: string; added: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`btn btn-small min-w-20 ${added > 0 ? "btn-primary" : "btn-ghost border-accent bg-white text-accent"}`}
      onClick={onClick}
    >
      {added > 0 ? (
        <>
          <span className="sr-only">{name}: </span>
          <span className="tabular-nums">{added} added</span>
          <span className="sr-only">. Add another</span>
          <Plus className="size-4" aria-hidden />
        </>
      ) : (
        <>
          Add<span className="sr-only"> {name}</span>
        </>
      )}
    </button>
  );
}

/** Size, milk, extras and the like, picked before a dish goes into the order. */
function ChoiceSheet({
  item,
  room,
  onAdd,
  onClose
}: {
  item: MenuItem;
  /** How many more units the order can take. */
  room: number;
  onAdd: (choices: CartChoice[], quantity: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLFormElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const [quantity, setQuantity] = useState(1);
  // A required pick-one choice starts on its first option, the usual default (Regular size, regular milk).
  const [picked, setPicked] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      item.choices
        .filter((group) => group.pick === "one" && group.required && group.options[0])
        .map((group) => [group.name, [group.options[0]?.name ?? ""]])
    )
  );
  const choices = Object.entries(picked).flatMap(([group, options]) => options.map((option) => ({ group, option })));
  const resolved = resolveChoices(item.choices, choices);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    dialog.current?.focus();
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  const toggle = (group: string, option: string, single: boolean) =>
    setPicked((current) => {
      const now = current[group] ?? [];
      if (single) return { ...current, [group]: option ? [option] : [] };
      return { ...current, [group]: now.includes(option) ? now.filter((name) => name !== option) : [...now, option] };
    });

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-white outline-none sm:max-h-[90dvh] sm:rounded-3xl max-sm:rounded-t-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (resolved) onAdd(choices, quantity);
        }}
      >
        <div className="flex items-center gap-2 border-b border-line px-2 py-2">
          <button
            type="button"
            className="grid size-11 cursor-pointer place-items-center rounded-full hover:bg-soft"
            onClick={onClose}
            aria-label="Back to the menu"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <h2 id={titleId} className="flex min-w-0 items-center gap-2 text-lg font-semibold">
            <VegMark veg={item.veg} />
            <span className="truncate">{item.name}</span>
          </h2>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {item.choices.map((group) => {
            const single = group.pick === "one";
            const hint = group.required ? (single ? "Choose 1" : "Choose at least 1") : "Optional";
            return (
              <fieldset key={group.name} className="mt-4">
                <legend className="flex w-full items-baseline justify-between gap-3 font-semibold">
                  {group.name}
                  <span className="text-xs font-normal text-muted">{hint}</span>
                </legend>
                <div className="mt-2 divide-y divide-line rounded-2xl border border-line">
                  {single && !group.required && (
                    <ChoiceOption
                      type="radio"
                      name={group.name}
                      label="None"
                      price={0}
                      checked={(picked[group.name] ?? []).length === 0}
                      onChange={() => toggle(group.name, "", true)}
                    />
                  )}
                  {group.options.map((option) => (
                    <ChoiceOption
                      key={option.name}
                      type={single ? "radio" : "checkbox"}
                      name={group.name}
                      label={option.name}
                      price={option.price_paise}
                      checked={(picked[group.name] ?? []).includes(option.name)}
                      onChange={() => toggle(group.name, option.name, single)}
                    />
                  ))}
                </div>
              </fieldset>
            );
          })}
        </div>
        {room <= 0 && <p className="border-t border-line px-4 pt-3 text-sm text-muted">{orderUnitsText}</p>}
        <div className="flex items-center gap-3 border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <Stepper
            name={item.name}
            quantity={quantity}
            max={Math.max(1, room)}
            onChange={(next) => setQuantity(Math.max(1, next))}
          />
          <button type="submit" className="btn btn-primary h-13 flex-1 text-base" disabled={!resolved || room <= 0}>
            {resolved ? `Add · ${formatPaise((item.price_paise + resolved.extra) * quantity)}` : "Choose to add"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ChoiceOption({
  type,
  name,
  label,
  price,
  checked,
  onChange
}: {
  type: "radio" | "checkbox";
  name: string;
  label: string;
  price: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3.5">
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-5 shrink-0 accent-[var(--color-ink)]"
      />
      <span className="flex-1">{label}</span>
      {price > 0 && <span className="text-sm text-muted tabular-nums">+{formatPaise(price)}</span>}
    </label>
  );
}

function WelcomeCard({
  settings,
  tableLabel,
  pickup,
  room,
  showOffer
}: {
  settings: Settings;
  tableLabel: string;
  pickup: boolean;
  room: boolean;
  showOffer: boolean;
}) {
  const titleId = useId();
  const restaurant = settings.restaurant_name;
  return (
    <section aria-labelledby={titleId} className="mt-4 rounded-2xl border border-accent/25 bg-accent/5 p-4">
      <h2 id={titleId} className="font-semibold">
        {room
          ? `Welcome. You're in ${placeName(tableLabel, false, true)}.`
          : dinerMessage(pickup ? "welcomePickupTitle" : "welcomeTitle", { table: tableLabel, restaurant })}
      </h2>
      <p className="mt-1 text-sm text-muted">
        {room
          ? "Choose your dishes and order from your phone. We'll bring your order to your room."
          : dinerMessage(pickup ? "welcomePickupBody" : "welcomeBody", { restaurant })}
      </p>
      {showOffer && <OfferBadge offer={settings.welcome_offer} label={dinerMessage("welcomeOfferLabel")} />}
      {showOffer && <p className="mt-2 text-sm text-muted">{dinerMessage("welcomeOfferHow")}</p>}
    </section>
  );
}

function OfferBadge({ offer, label }: { offer: string; label: string }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-accent/20">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-on-accent">
        <Gift className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] text-muted">{label}</p>
        <p className="font-semibold leading-snug">{offer}</p>
      </div>
    </div>
  );
}

/** The words on each way-to-pay card. Paying at the counter happens after the meal at a table, or on collecting. */
function payOption(method: PaymentMethod, pickup: boolean) {
  if (method === "room")
    return { title: "Add to my room bill", hint: "Pay at checkout by cash, card or UPI.", icon: BedDouble };
  if (method === "upi")
    return { title: "Pay now by UPI", hint: "Scan the QR or open your UPI app on the next screen.", icon: QrCode };
  if (method === "online") return { title: "Pay online", hint: "Card or UPI, through Razorpay.", icon: CreditCard };
  return {
    title: "Pay at the counter",
    hint: pickup ? "Cash, card or UPI when you collect your order." : "Cash, card or UPI after your meal.",
    icon: Banknote
  };
}

function Checkout({
  tableCode,
  place,
  pickup,
  room: isRoom,
  settings,
  lines,
  subtotal,
  phoneCheck,
  offerSignup,
  turnstile,
  onChange,
  onClose,
  onPlaced
}: {
  tableCode: string;
  /** "Table 4", or a pickup point's name such as "Counter". */
  place: string;
  pickup: boolean;
  room: boolean;
  settings: Settings;
  lines: Line[];
  subtotal: number;
  phoneCheck: boolean;
  /** Off on the showcase, where the code is shown on screen and a number can't be signed up for offers. */
  offerSignup: boolean;
  turnstile: TurnstileConfig;
  onChange: (key: string, quantity: number) => void;
  onClose: () => void;
  onPlaced: (path: string) => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [addNumber, setAddNumber] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const [check, setCheck] = useState<CheckState>({ step: "number", error: "" });
  const payChoices = paymentChoices(settings, isRoom);
  // Paying at the counter needs the guest at the venue when the owner saved its location; the server checks it.
  const counterNeedsSpot = !isRoom && venuePoint(settings) !== null;
  const [locating, setLocating] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod>(payChoices[0] ?? "counter");
  const proofKey = `tablenine:stay:${tableCode}`;
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [stayProof, setStayProof] = useState("");
  useEffect(() => {
    if (!isRoom) return;
    try {
      const saved = sessionStorage.getItem(proofKey);
      if (saved) setStayProof(saved);
    } catch {
      // Storage is off in this browser: the guest types the PIN for each order.
    }
  }, [isRoom, proofKey]);
  const [checkingPin, startCheckingPin] = useTransition();
  const [error, setError] = useState("");
  const [paymentStuck, setPaymentStuck] = useState<PendingPayment | null>(null);
  const [pending, startTransition] = useTransition();
  /** Which number-check step is running, so only its own button says so; null while ordering or paying. */
  const [codeWork, setCodeWork] = useState<"send" | "verify" | null>(null);
  const human = useTurnstile(turnstile, "diner");
  const onCloseRef = useRef(onClose);
  const busy = useRef(false);
  const razorpayOpen = useRef(false);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    busy.current = pending;
  }, [pending]);

  const offerOn = phoneCheck && settings.welcome_offer_enabled;
  const room = maxOrderUnits - lines.reduce((sum, line) => sum + line.quantity, 0);
  const getsDiscount = offerOn && check.step === "checked" && !check.returning && settings.welcome_discount_percent > 0;
  const totals = orderTotals(subtotal, settings.tax_percent, getsDiscount ? settings.welcome_discount_percent : 0);

  useEffect(() => {
    if (addNumber) nameInput.current?.focus();
  }, [addNumber]);

  const skipNumber = () => {
    setAddNumber(false);
    setCheck({ step: "number", error: "" });
    setCode("");
  };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    dialog.current?.focus();
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy.current && !razorpayOpen.current) onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (lines.length === 0) onCloseRef.current();
  }, [lines.length]);

  const enterTo = (action: () => void, allowed: boolean) => (event: ReactKeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (allowed && !pending) action();
  };

  // A server action that throws (a lost connection, a server fault) shows a message instead of taking down the page.
  const attempt = (run: () => Promise<void>, onFail: () => void) =>
    startTransition(async () => {
      try {
        await run();
      } catch {
        onFail();
      }
    });
  const offline = "Something went wrong on our side. Please try again.";

  const sendCode = () => {
    setCodeWork("send");
    attempt(
      async () => {
        const result = await requestCodeAction(tableCode, phone, await human.getToken());
        human.reset();
        if (!result.ok) return setCheck({ step: "number", error: result.error });
        setCode("");
        setCheck({ step: "code", phone: result.value.phone, demoCode: result.value.demoCode, error: "" });
      },
      () => setCheck({ step: "number", error: offline })
    );
  };

  const verify = () => {
    setCodeWork("verify");
    attempt(
      async () => {
        if (check.step !== "code") return;
        const result = await verifyCodeAction(check.phone, code);
        if (!result.ok) return setCheck({ ...check, error: result.error });
        setCheck({
          step: "checked",
          phone: result.value.phone,
          proof: result.value.proof,
          returning: result.value.returning
        });
      },
      () => setCheck((current) => (current.step === "code" ? { ...current, error: offline } : current))
    );
  };

  const forgetProof = () => {
    setStayProof("");
    setPin("");
    try {
      sessionStorage.removeItem(proofKey);
    } catch {
      // Nothing to clear.
    }
  };

  const checkPin = () =>
    startCheckingPin(async () => {
      setPinError("");
      try {
        const result = await verifyRoomPinAction(tableCode, pin);
        if (!result.ok) return setPinError(result.error);
        setStayProof(result.value.proof);
        setPin("");
        try {
          sessionStorage.setItem(proofKey, result.value.proof);
        } catch {
          // The proof still works for this order.
        }
      } catch {
        setPinError(offline);
      }
    });

  const statusPath = (orderId: string, token: string) => `/o/${orderId}?k=${token}&t=${tableCode}`;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setCodeWork(null);
    if (payment === "room" && !stayProof) return setError("Please check your room PIN first.");
    attempt(
      async () => {
        let location: GuestSpot | null = null;
        if (payment === "counter" && counterNeedsSpot) {
          setLocating(true);
          location = await currentSpot().finally(() => setLocating(false));
        }
        const result = await placeOrderAction({
          tableCode,
          cart: lines.map((line) => ({ itemId: line.item.id, quantity: line.quantity, choices: line.choices })),
          note,
          payment,
          stayProof: payment === "room" ? stayProof : null,
          location,
          guest: check.step === "checked" ? { name, phone: check.phone, proof: check.proof, optIn } : null,
          turnstileToken: await human.getToken()
        });
        human.reset();
        if (!result.ok) {
          if (payment === "room") forgetProof();
          return setError(result.error);
        }
        const { orderId, token, checkout } = result.value;
        const path = statusPath(orderId, token);
        if (!checkout) return onPlaced(path);
        await openCheckout({ orderId, token, path, checkout });
      },
      () => setError("We couldn't place the order. Please try again, or ask the staff.")
    );
  };

  const openCheckout = async ({ orderId, token, path, checkout }: PendingPayment) => {
    setError("");
    if (!(await loadRazorpay()) || !window.Razorpay) {
      setPaymentStuck({ orderId, token, path, checkout });
      return setError(
        isRoom
          ? "We couldn't open online payment. You can pay the staff when your order arrives."
          : "We couldn't open online payment. You can pay at the counter instead."
      );
    }
    const razorpay = new window.Razorpay({
      key: checkout.keyId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: place,
      order_id: checkout.razorpayOrderId,
      prefill: checkout.contact ? { contact: checkout.contact } : undefined,
      theme: { color: checkout.color },
      handler: async (response: RazorpayResponse) => {
        razorpayOpen.current = false;
        try {
          const confirmed = await confirmPaymentAction(
            orderId,
            token,
            response.razorpay_payment_id,
            response.razorpay_signature
          );
          if (!confirmed.ok) setError(confirmed.error);
        } catch {
          setError("We couldn't confirm your payment. The order page shows its state.");
        } finally {
          onPlaced(path);
        }
      },
      modal: {
        ondismiss: () => {
          razorpayOpen.current = false;
          setPaymentStuck({ orderId, token, path, checkout });
          setError(
            isRoom
              ? "Payment wasn't finished. Try again, or pay the staff when your order arrives."
              : "Payment wasn't finished. Try again, or pay at the counter."
          );
        }
      }
    });
    razorpayOpen.current = true;
    razorpay.open();
  };

  const payAtCounter = () =>
    attempt(
      async () => {
        if (!paymentStuck) return;
        setError("");
        let location: GuestSpot | null = null;
        if (counterNeedsSpot) {
          setLocating(true);
          location = await currentSpot().finally(() => setLocating(false));
        }
        const result = await switchToCounterAction(paymentStuck.orderId, paymentStuck.token, location);
        if (!result.ok && result.error !== "This order is already paid.") return setError(result.error);
        onPlaced(paymentStuck.path);
      },
      () => setError("We couldn't switch to paying at the counter. Please ask the staff.")
    );

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-white outline-none sm:max-h-[90dvh] sm:rounded-3xl max-sm:rounded-t-3xl"
      >
        <div className="flex items-center gap-2 border-b border-line px-2 py-2">
          <button
            type="button"
            className="grid size-11 cursor-pointer place-items-center rounded-full hover:bg-soft"
            onClick={onClose}
            aria-label="Back to the menu"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <h2 id={titleId} className="text-lg font-semibold">
            Your order · {place}
          </h2>
        </div>

        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-4 pb-4">
            <ul className="divide-y divide-line">
              {lines.map(({ key, item, quantity, summary, unit }) => (
                <li key={key} className="flex items-center gap-3 py-3">
                  {item.image_url && (
                    <DishImage src={item.image_url} size={48} className="size-12 shrink-0 rounded-xl object-cover" />
                  )}
                  <VegMark veg={item.veg} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{item.name}</p>
                    {summary && <p className="text-sm text-muted">{summary}</p>}
                    <p className="text-sm text-muted tabular-nums">{formatPaise(unit * quantity)}</p>
                  </div>
                  <Stepper
                    name={summary ? `${item.name} (${summary})` : item.name}
                    quantity={quantity}
                    max={quantity + room}
                    onChange={(next) => onChange(key, next)}
                  />
                </li>
              ))}
            </ul>
            {room <= 0 && <p className="text-sm text-muted">{orderUnitsText}</p>}

            <label htmlFor="order-note" className="label mt-3">
              Anything the kitchen should know? <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="order-note"
              className="field"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder="No onion, less sugar…"
            />

            {phoneCheck && (
              <fieldset className="mt-5 rounded-2xl border border-accent/25 bg-accent/5 p-4">
                <legend className="sr-only">{dinerMessage("numberTitle")}</legend>
                {offerOn && <OfferBadge offer={settings.welcome_offer} label={dinerMessage("numberOfferLabel")} />}
                {!addNumber && (
                  <>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {offerOn && <li>{dinerMessage("numberNew")}</li>}
                      {offerSignup && (
                        <li>{dinerMessage("numberRegular", { restaurant: settings.restaurant_name })}</li>
                      )}
                    </ul>
                    <button type="button" className="btn btn-ink mt-3 w-full" onClick={() => setAddNumber(true)}>
                      {dinerMessage("numberButton")}
                    </button>
                    <p className="mt-2 text-center text-sm text-muted">{dinerMessage("numberOptional")}</p>
                  </>
                )}
                {addNumber && check.step === "number" && (
                  <>
                    <p className="mt-3 text-sm text-muted">{dinerMessage("numberCheck")}</p>
                    <label htmlFor="guest-name" className="label mt-3">
                      Name <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <input
                      id="guest-name"
                      ref={nameInput}
                      className="field"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      onKeyDown={enterTo(() => {}, false)}
                      maxLength={60}
                      autoComplete="given-name"
                    />
                    <label htmlFor="guest-phone" className="label mt-3">
                      WhatsApp number
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="guest-phone"
                        className="field"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        onKeyDown={enterTo(sendCode, phone.trim().length >= 10)}
                        maxLength={16}
                        placeholder="98765 43210"
                        aria-invalid={check.error ? true : undefined}
                        aria-describedby={check.error ? "phone-error" : undefined}
                      />
                      <button
                        type="button"
                        className="btn btn-ink shrink-0"
                        onClick={sendCode}
                        disabled={pending || phone.trim().length < 10}
                      >
                        {pending && codeWork === "send" ? "Sending…" : "Send code"}
                      </button>
                    </div>
                    {check.error && (
                      <p id="phone-error" className="mt-2 text-sm text-nonveg" role="alert">
                        {check.error}
                      </p>
                    )}
                    <button
                      type="button"
                      className="mt-1 min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4"
                      onClick={skipNumber}
                    >
                      {dinerMessage("numberNotNow")}
                    </button>
                  </>
                )}
                {addNumber && check.step === "code" && (
                  <>
                    {check.demoCode ? (
                      <p className="mt-3 rounded-xl border border-line bg-white px-3 py-2 text-sm" role="status">
                        Your code: <strong className="font-mono tracking-widest">{check.demoCode}</strong>. A live
                        restaurant or cafe sends it on WhatsApp.
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-muted" role="status">
                        We sent a 6-digit code to your WhatsApp.
                      </p>
                    )}
                    <label htmlFor="guest-code" className="label mt-3">
                      Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="guest-code"
                        className="field font-mono tracking-[0.3em]"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={code}
                        onChange={(event) => setCode(event.target.value)}
                        onKeyDown={enterTo(verify, code.trim().length >= 6)}
                        maxLength={6}
                        aria-invalid={check.error ? true : undefined}
                        aria-describedby={check.error ? "code-error" : undefined}
                      />
                      <button
                        type="button"
                        className="btn btn-ink shrink-0"
                        onClick={verify}
                        disabled={pending || code.trim().length < 6}
                      >
                        {pending && codeWork === "verify" ? "Checking…" : "Check"}
                      </button>
                    </div>
                    {check.error && (
                      <p id="code-error" className="mt-2 text-sm text-nonveg" role="alert">
                        {check.error}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-x-5">
                      <button
                        type="button"
                        className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4"
                        onClick={() => setCheck({ step: "number", error: "" })}
                      >
                        Use a different number
                      </button>
                      <button
                        type="button"
                        className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4"
                        onClick={skipNumber}
                      >
                        {dinerMessage("numberNotNow")}
                      </button>
                    </div>
                  </>
                )}
                {addNumber && check.step === "checked" && (
                  <>
                    <p className="mt-3 flex items-start gap-2 text-sm" role="status">
                      <Check className="mt-0.5 size-4 shrink-0 text-veg" aria-hidden />
                      {offerOn
                        ? dinerMessage(check.returning ? "offerUsedBefore" : "offerAdded")
                        : dinerMessage("numberChecked")}
                    </p>
                    {offerSignup && (
                      <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          className="mt-0.5 size-5 shrink-0 accent-[var(--color-ink)]"
                          checked={optIn}
                          onChange={(event) => setOptIn(event.target.checked)}
                        />
                        <span>{dinerMessage("optIn", { restaurant: settings.restaurant_name })}</span>
                      </label>
                    )}
                  </>
                )}
              </fieldset>
            )}

            {isRoom && payChoices.length === 0 && (
              <p
                className="mt-5 rounded-xl border border-nonveg/30 bg-nonveg/5 px-3 py-2 text-sm text-nonveg"
                role="alert"
              >
                Room service ordering isn't available right now. Please call the front desk.
              </p>
            )}
            {payChoices.length > 1 && (
              <fieldset className="mt-5">
                <legend className="label">How would you like to pay?</legend>
                <div className="grid gap-2">
                  {payChoices.map((value) => {
                    const option = payOption(value, pickup);
                    const Icon = option.icon;
                    return (
                      <label
                        key={value}
                        className="flex min-h-18 cursor-pointer items-center gap-3 rounded-2xl border border-line px-4 py-3 has-[:checked]:border-ink has-[:checked]:bg-soft has-[:checked]:ring-1 has-[:checked]:ring-ink"
                      >
                        <input
                          type="radio"
                          name="payment"
                          value={value}
                          checked={payment === value}
                          onChange={() => setPayment(value)}
                          className="size-5 shrink-0 accent-[var(--color-ink)]"
                        />
                        <Icon className="size-6 shrink-0 text-muted" aria-hidden />
                        <span className="min-w-0">
                          <span className="block font-semibold">{option.title}</span>
                          <span className="block text-sm text-muted">{option.hint}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {payment === "counter" && counterNeedsSpot && payChoices.includes("counter") && (
              <p className="mt-2 text-sm text-muted">
                To pay at the counter, we check you're here using your phone's location.
              </p>
            )}
            {payment === "room" && payChoices.includes("room") && (
              <div className="mt-4">
                {stayProof ? (
                  <p className="flex flex-wrap items-center gap-x-3 text-sm" aria-live="polite">
                    <span className="flex items-start gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-veg" aria-hidden />
                      PIN checked. Orders go on your room bill.
                    </span>
                    <button
                      type="button"
                      className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4"
                      onClick={forgetProof}
                    >
                      Use a different PIN
                    </button>
                  </p>
                ) : (
                  <>
                    {payChoices.length === 1 && (
                      <p className="mb-3 text-sm text-muted">
                        Orders go on your room bill. You pay at checkout by cash, card or UPI.
                      </p>
                    )}
                    <label htmlFor="room-pin" className="label">
                      Room PIN from the front desk
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="room-pin"
                        className="field font-mono tracking-[0.3em]"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={4}
                        value={pin}
                        onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                        onKeyDown={enterTo(checkPin, pin.length === 4 && !checkingPin)}
                        aria-invalid={pinError ? true : undefined}
                        aria-describedby={pinError ? "room-pin-error" : undefined}
                      />
                      <button
                        type="button"
                        className="btn btn-ink shrink-0"
                        onClick={checkPin}
                        disabled={checkingPin || pin.length !== 4}
                      >
                        {checkingPin ? "Checking…" : "Check PIN"}
                      </button>
                    </div>
                    {pinError && (
                      <p id="room-pin-error" className="mt-2 text-sm text-nonveg" role="alert">
                        {pinError}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
            {payChoices.length === 1 && payment === "upi" && (
              <p className="mt-5 text-sm text-muted">You pay by UPI on the next screen, after you place the order.</p>
            )}

            <dl className="mt-5 space-y-1.5 text-[15px] tabular-nums">
              <div className="flex justify-between">
                <dt className="text-muted">Items</dt>
                <dd>{formatPaise(subtotal)}</dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between font-medium text-veg">
                  <dt>
                    {dinerMessage("discountLine")} ({settings.welcome_discount_percent}%)
                  </dt>
                  <dd>−{formatPaise(totals.discount)}</dd>
                </div>
              )}
              {settings.tax_percent > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">
                    {settings.tax_label} ({settings.tax_percent}%)
                  </dt>
                  <dd>{formatPaise(totals.tax)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd>{formatPaise(totals.total)}</dd>
              </div>
            </dl>
          </div>

          <div className="border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {human.enabled && <div ref={human.box} className="mb-2 empty:hidden" />}
            {error && (
              <p className="mb-2 flex items-start gap-2 text-sm text-nonveg" role="alert">
                <X className="mt-0.5 size-4 shrink-0" aria-hidden />
                {error}
              </p>
            )}
            {paymentStuck ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openCheckout(paymentStuck)}
                  disabled={pending}
                >
                  Try paying again
                </button>
                <button type="button" className="btn btn-ghost" onClick={payAtCounter} disabled={pending}>
                  {isRoom ? "Pay the staff when it arrives" : "Pay at the counter"}
                </button>
              </div>
            ) : (
              <button
                type="submit"
                className="btn btn-primary h-13 w-full text-base"
                disabled={
                  pending || !settings.accepting_orders || payChoices.length === 0 || (payment === "room" && !stayProof)
                }
              >
                {locating
                  ? "Checking your location…"
                  : pending && codeWork === null
                    ? "Placing your order…"
                    : payment === "online"
                      ? `Pay ${formatPaise(totals.total)}`
                      : payment === "upi"
                        ? `Place order and pay by UPI · ${formatPaise(totals.total)}`
                        : `Place order · ${formatPaise(totals.total)}`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
