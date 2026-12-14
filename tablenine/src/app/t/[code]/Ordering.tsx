"use client";

import { Check, ChevronLeft, Gift, Minus, Plus, ShoppingBag, X } from "lucide-react";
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
import { VegMark } from "@/components/VegMark";
import { formatPaise, orderTotals } from "@/lib/core";
import type { Category, MenuItem, Settings } from "@/lib/data";
import { dinerMessage } from "@/lib/messages";
import {
  confirmPaymentAction,
  placeOrderAction,
  requestCodeAction,
  switchToCounterAction,
  verifyCodeAction
} from "./actions";

type Props = {
  tableCode: string;
  tableLabel: string;
  settings: Settings;
  categories: Category[];
  items: MenuItem[];
  phoneCheck: boolean;
  demo: boolean;
};

type Cart = Record<string, number>;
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

function Stepper({ name, quantity, onChange }: { name: string; quantity: number; onChange: (next: number) => void }) {
  if (quantity === 0) {
    return (
      <button
        type="button"
        className="btn btn-ghost btn-small min-w-20 border-accent bg-white text-accent"
        onClick={() => onChange(1)}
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
        disabled={quantity >= 50}
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function Ordering({ tableCode, tableLabel, settings, categories, items, phoneCheck, demo }: Props) {
  const router = useRouter();
  const storageKey = `tablenine:cart:${tableCode}`;
  const [cart, setCart] = useState<Cart>({});
  const [vegOnly, setVegOnly] = useState(false);
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const cartButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const [activeCategory, setActiveCategory] = useState(categories[0]?.id ?? "");
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") as Cart;
      const valid = Object.fromEntries(Object.entries(saved).filter(([id, qty]) => byId.get(id)?.available && qty > 0));
      setCart(valid);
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

  const change = (itemId: string, quantity: number) => {
    setCart((current) => {
      const next = { ...current };
      if (quantity <= 0) delete next[itemId];
      else next[itemId] = Math.min(50, quantity);
      return next;
    });
  };

  const lines = Object.entries(cart)
    .map(([id, quantity]) => ({ item: byId.get(id), quantity }))
    .filter((line): line is { item: MenuItem; quantity: number } => Boolean(line.item?.available));
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.item.price_paise * line.quantity, 0);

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
      <div inert={open}>
        <header className="px-4 pt-6 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{settings.restaurant_name}</h1>
              {settings.tagline && <p className="mt-1 text-[15px] text-muted">{settings.tagline}</p>}
            </div>
            <span className="chip shrink-0 border-accent/30 bg-accent/10 py-1 text-[13px]">Table {tableLabel}</span>
          </div>
          <WelcomeCard
            settings={settings}
            tableLabel={tableLabel}
            showOffer={phoneCheck && settings.welcome_offer_enabled}
          />
          {demo && (
            <p className="mt-3 rounded-xl bg-soft px-3 py-2 text-[13px] text-muted">
              The prices here are examples. Orders go to TableNine's own kitchen screen, not a restaurant.
            </p>
          )}
          {!settings.accepting_orders && (
            <p
              className="mt-3 rounded-xl border border-nonveg/30 bg-nonveg/5 px-3 py-2 text-sm text-nonveg"
              role="status"
            >
              The kitchen isn&apos;t taking orders right now. You can still browse the menu.
            </p>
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
          {sections.length === 0 && <p className="mt-10 text-center text-muted">No dishes here yet.</p>}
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
                          settings.accepting_orders && (
                            <Stepper
                              name={item.name}
                              quantity={cart[item.id] ?? 0}
                              onChange={(next) => change(item.id, next)}
                            />
                          )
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

      {open && (
        <Checkout
          tableCode={tableCode}
          tableLabel={tableLabel}
          settings={settings}
          lines={lines}
          subtotal={subtotal}
          phoneCheck={phoneCheck}
          offerSignup={!demo}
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

function WelcomeCard({
  settings,
  tableLabel,
  showOffer
}: {
  settings: Settings;
  tableLabel: string;
  showOffer: boolean;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-4 rounded-2xl border border-accent/25 bg-accent/5 p-4">
      <h2 id={titleId} className="font-semibold">
        {dinerMessage("welcomeTitle", { table: tableLabel, restaurant: settings.restaurant_name })}
      </h2>
      <p className="mt-1 text-sm text-muted">{dinerMessage("welcomeBody", { restaurant: settings.restaurant_name })}</p>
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

function Checkout({
  tableCode,
  tableLabel,
  settings,
  lines,
  subtotal,
  phoneCheck,
  offerSignup,
  onChange,
  onClose,
  onPlaced
}: {
  tableCode: string;
  tableLabel: string;
  settings: Settings;
  lines: { item: MenuItem; quantity: number }[];
  subtotal: number;
  phoneCheck: boolean;
  /** Off on the showcase, where the code is shown on screen and a number can't be signed up for offers. */
  offerSignup: boolean;
  onChange: (itemId: string, quantity: number) => void;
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
  const [payment, setPayment] = useState<"counter" | "online">(settings.pay_at_counter ? "counter" : "online");
  const [error, setError] = useState("");
  const [paymentStuck, setPaymentStuck] = useState<PendingPayment | null>(null);
  const [pending, startTransition] = useTransition();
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
  const offerPhrase = settings.welcome_offer.charAt(0).toLowerCase() + settings.welcome_offer.slice(1);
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

  const sendCode = () =>
    attempt(
      async () => {
        const result = await requestCodeAction(tableCode, phone);
        if (!result.ok) return setCheck({ step: "number", error: result.error });
        setCode("");
        setCheck({ step: "code", phone: result.value.phone, demoCode: result.value.demoCode, error: "" });
      },
      () => setCheck({ step: "number", error: offline })
    );

  const verify = () =>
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

  const statusPath = (orderId: string, token: string) => `/o/${orderId}?k=${token}&t=${tableCode}`;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    attempt(
      async () => {
        const result = await placeOrderAction({
          tableCode,
          cart: lines.map((line) => ({ itemId: line.item.id, quantity: line.quantity })),
          note,
          payment,
          guest: check.step === "checked" ? { name, phone: check.phone, proof: check.proof, optIn } : null
        });
        if (!result.ok) return setError(result.error);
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
      return setError("We couldn't open online payment. You can pay at the counter instead.");
    }
    const razorpay = new window.Razorpay({
      key: checkout.keyId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: `Table ${tableLabel}`,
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
          setError("Payment wasn't finished. Try again, or pay at the counter.");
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
        await switchToCounterAction(paymentStuck.orderId, paymentStuck.token);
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
            Your order · Table {tableLabel}
          </h2>
        </div>

        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-4 pb-4">
            <ul className="divide-y divide-line">
              {lines.map(({ item, quantity }) => (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  {item.image_url && (
                    <DishImage src={item.image_url} size={48} className="size-12 shrink-0 rounded-xl object-cover" />
                  )}
                  <VegMark veg={item.veg} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{item.name}</p>
                    <p className="text-sm text-muted tabular-nums">{formatPaise(item.price_paise * quantity)}</p>
                  </div>
                  <Stepper name={item.name} quantity={quantity} onChange={(next) => onChange(item.id, next)} />
                </li>
              ))}
            </ul>

            <label htmlFor="order-note" className="label mt-3">
              Anything the kitchen should know? <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="order-note"
              className="field"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder="Less spicy, no onion…"
            />

            {phoneCheck && (
              <fieldset className="mt-5 rounded-2xl border border-accent/25 bg-accent/5 p-4">
                <legend className="sr-only">{dinerMessage("numberTitle")}</legend>
                {offerOn && <OfferBadge offer={settings.welcome_offer} label={dinerMessage("numberOfferLabel")} />}
                {!addNumber && (
                  <>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {offerOn && <li>{dinerMessage("numberNew", { offer: offerPhrase })}</li>}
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
                        Send code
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
                        restaurant sends it on WhatsApp.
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
                        Check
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

            {settings.pay_at_counter && settings.pay_online && (
              <fieldset className="mt-5">
                <legend className="label">How would you like to pay?</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["counter", "At the counter", "Cash, card or UPI"],
                      ["online", "Pay now", "UPI or card"]
                    ] as const
                  ).map(([value, title, hint]) => (
                    <label
                      key={value}
                      className="flex min-h-16 cursor-pointer flex-col justify-center rounded-2xl border border-line px-3.5 py-2 has-[:checked]:border-ink has-[:checked]:ring-1 has-[:checked]:ring-ink"
                    >
                      <span className="flex items-center gap-2 font-semibold">
                        <input
                          type="radio"
                          name="payment"
                          value={value}
                          checked={payment === value}
                          onChange={() => setPayment(value)}
                          className="size-4 accent-[var(--color-ink)]"
                        />
                        {title}
                      </span>
                      <span className="ml-6 text-xs text-muted">{hint}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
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
                  Pay at the counter
                </button>
              </div>
            ) : (
              <button
                type="submit"
                className="btn btn-primary h-13 w-full text-base"
                disabled={pending || !settings.accepting_orders}
              >
                {pending
                  ? "Placing your order…"
                  : payment === "online"
                    ? `Pay ${formatPaise(totals.total)}`
                    : `Place order · ${formatPaise(totals.total)}`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
