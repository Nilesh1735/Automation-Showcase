"use client";

import { Bell, BellOff, ChevronDown, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { VegMark } from "@/components/VegMark";
import {
  finishedName,
  formatPaise,
  nextStatus,
  type OrderStatus,
  orderLabel,
  placeName,
  statusNames
} from "@/lib/core";
import { orderColumns } from "@/lib/columns";
import type { Order } from "@/lib/data";
import { browserClient } from "@/lib/supabase/browser";
import { markPaidAction, setAcceptingOrdersAction, setOrderStatusAction } from "../../actions";
import { startOfTodayIST } from "./today";

type Props = {
  initialOrders: Order[];
  initialAccepting: boolean;
  canPause: boolean;
  renderedAt: number;
};
type Link = "connecting" | "live" | "down";

const columns = [
  { status: "placed", empty: "No new orders." },
  { status: "preparing", empty: "Nothing in the kitchen." },
  { status: "ready", empty: "Nothing waiting to go out." }
] as const;

const actionLabel: Partial<Record<OrderStatus, string>> = {
  preparing: "Start preparing",
  ready: "Mark ready",
  served: "Mark served"
};

const soundKey = "tablenine.orderSound";

function playChime(context: AudioContext) {
  const start = context.currentTime;
  [660, 880].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const at = start + index * 0.18;
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.4);
  });
}

export function OrdersBoard({ initialOrders, initialAccepting, canPause, renderedAt }: Props) {
  const [orders, setOrders] = useState(initialOrders);
  const [now, setNow] = useState(renderedAt);
  const [link, setLink] = useState<Link>("connecting");
  const [sound, setSound] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [flashing, setFlashing] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [accepting, setAccepting] = useState(initialAccepting);
  const [pauseError, setPauseError] = useState("");
  const [showDone, setShowDone] = useState(false);

  const known = useRef(new Set(initialOrders.map((order) => order.id)));
  const pending = useRef(0);
  const soundOn = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const reducedMotion = useRef(false);
  const requestId = useRef(0);
  const timeouts = useRef(new Set<number>());
  const soundButton = useRef<HTMLButtonElement>(null);
  const [lastOk, setLastOk] = useState<Date | null>(null);

  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pendingTimeouts = timeouts.current;
    let armed = false;
    const enable = (event: Event) => {
      if (soundButton.current?.contains(event.target as Node)) return;
      disarm();
      audio.current ??= new AudioContext();
      void audio.current.resume();
      soundOn.current = true;
      setSound(true);
    };
    const disarm = () => {
      if (!armed) return;
      armed = false;
      window.removeEventListener("pointerdown", enable, true);
      window.removeEventListener("keydown", enable, true);
    };
    if (window.localStorage.getItem(soundKey) === "on") {
      armed = true;
      window.addEventListener("pointerdown", enable, true);
      window.addEventListener("keydown", enable, true);
    }
    return () => {
      disarm();
      for (const id of pendingTimeouts) window.clearTimeout(id);
      pendingTimeouts.clear();
      void audio.current?.close();
      audio.current = null;
    };
  }, []);

  const announce = useCallback((fresh: Order[]) => {
    const labels = fresh
      .map((order) => `${orderLabel(order.number)} for ${placeName(order.table_label, order.pickup)}`)
      .join(", ");
    setAnnouncement("");
    const say = window.setTimeout(() => {
      timeouts.current.delete(say);
      setAnnouncement(`New order ${labels}`);
    }, 100);
    timeouts.current.add(say);
    if (!reducedMotion.current) {
      const ids = fresh.map((order) => order.id);
      setFlashing((current) => new Set([...current, ...ids]));
      const flash = window.setTimeout(() => {
        timeouts.current.delete(flash);
        setFlashing((current) => {
          const next = new Set(current);
          for (const id of ids) next.delete(id);
          return next;
        });
      }, 4000);
      timeouts.current.add(flash);
    }
    if (soundOn.current && audio.current) {
      if (audio.current.state === "suspended") void audio.current.resume();
      playChime(audio.current);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (pending.current > 0) return;
    const id = ++requestId.current;
    let data: unknown[] | null = null;
    let failed = false;
    try {
      const result = await browserClient()
        .from("orders")
        .select(orderColumns)
        .gte("created_at", startOfTodayIST())
        .order("created_at", { ascending: false });
      data = result.data;
      failed = Boolean(result.error) || !result.data;
    } catch {
      failed = true;
    }
    if (id !== requestId.current) return;
    if (failed || !data) {
      setLink("down");
      return;
    }
    if (pending.current > 0) return;
    setLink("live");
    setLastOk(new Date());
    const next = data as unknown as Order[];
    const fresh = next.filter((order) => !known.current.has(order.id));
    for (const order of next) known.current.add(order.id);
    setOrders(next);
    setNow(Date.now());
    if (fresh.length > 0) announce(fresh);
  }, [announce]);

  useEffect(() => {
    const supabase = browserClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 600);
    };
    const channel = supabase
      .channel("kitchen-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, schedule)
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          setLink("live");
          schedule();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setLink("down");
      });
    const poll = window.setInterval(() => void refresh(), 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  function toggleSound() {
    const turnOn = !sound;
    if (turnOn) {
      audio.current ??= new AudioContext();
      void audio.current.resume();
      playChime(audio.current);
    }
    soundOn.current = turnOn;
    setSound(turnOn);
    window.localStorage.setItem(soundKey, turnOn ? "on" : "off");
  }

  async function change(order: Order, patch: Partial<Order>, run: () => Promise<{ error: string }>) {
    const before = order;
    pending.current += 1;
    setBusy((current) => new Set(current).add(order.id));
    setErrors((current) => ({ ...current, [order.id]: "" }));
    setOrders((list) => list.map((item) => (item.id === order.id ? { ...item, ...patch } : item)));
    let message = "";
    try {
      message = (await run()).error;
    } catch {
      message = "That didn't save. Please try again.";
    }
    pending.current -= 1;
    setBusy((current) => {
      const next = new Set(current);
      next.delete(order.id);
      return next;
    });
    if (message) {
      setOrders((list) => list.map((item) => (item.id === order.id ? before : item)));
      setErrors((current) => ({ ...current, [order.id]: message }));
    }
    void refresh();
  }

  const advance = (order: Order) => {
    const next = nextStatus(order.status);
    if (next) void change(order, { status: next }, () => setOrderStatusAction(order.id, next));
  };
  const cancel = (order: Order) =>
    void change(order, { status: "cancelled" }, () => setOrderStatusAction(order.id, "cancelled"));
  const markPaid = (order: Order) => void change(order, { payment_status: "paid" }, () => markPaidAction(order.id));

  async function togglePause() {
    const next = !accepting;
    setAccepting(next);
    setPauseError("");
    try {
      const result = await setAcceptingOrdersAction(next);
      if (result.error) throw new Error(result.error);
    } catch {
      setAccepting(!next);
      setPauseError("That didn't save. Please try again.");
    }
  }

  const live = orders.filter((order) => order.status !== "cancelled");
  const inKitchen = orders.filter((order) => order.status === "placed" || order.status === "preparing").length;
  const sales = live.reduce((sum, order) => sum + order.total_paise, 0);
  const unpaid = orders.filter(
    (order) => order.payment_method === "counter" && order.payment_status !== "paid" && order.status !== "cancelled"
  ).length;
  const finished = orders.filter((order) => order.status === "served" || order.status === "cancelled");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-white px-3 text-sm font-medium">
          <span
            className={`size-2 rounded-full ${link === "live" ? "bg-veg" : link === "down" ? "bg-nonveg" : "bg-amber-500"}`}
            aria-hidden
          />
          {link === "live"
            ? "Live"
            : link === "down"
              ? `Not updating${lastOk ? `, last updated ${lastOk.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`
              : "Connecting"}
        </span>
        <button type="button" ref={soundButton} onClick={toggleSound} aria-pressed={sound} className="btn btn-ghost">
          {sound ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
          {sound ? "Sound on" : "Sound off"}
        </button>
        {canPause && (
          <button
            type="button"
            onClick={() => void togglePause()}
            aria-pressed={!accepting}
            className="btn btn-ghost sm:ml-auto"
          >
            {accepting ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {accepting ? "Pause new orders" : "Resume new orders"}
          </button>
        )}
      </div>

      {pauseError && (
        <p role="alert" className="text-sm font-medium text-nonveg">
          {pauseError}
        </p>
      )}
      {!accepting && (
        <p
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
        >
          {canPause
            ? "New orders are paused. Guests can see the menu but can't place orders."
            : "New orders are paused. Ask a manager to resume them."}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Orders today" value={String(orders.length)} />
        <Stat label="In the kitchen now" value={String(inKitchen)} />
        <Stat label="Sales today" value={formatPaise(sales)} />
        <Stat label="Unpaid at counter" value={String(unpaid)} />
      </dl>

      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>

      {orders.length === 0 ? (
        <div className="card px-5 py-12 text-center">
          <p className="text-lg font-semibold">No orders yet today</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            New orders appear here as soon as a guest places one.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            {columns.map(({ status, empty }) => {
              const list = orders
                .filter((order) => order.status === status)
                .sort((a, b) => a.created_at.localeCompare(b.created_at));
              return (
                <section key={status} aria-labelledby={`col-${status}`} className="min-w-0 space-y-3">
                  <h2 id={`col-${status}`} className="flex items-center gap-2 text-base font-bold">
                    {statusNames[status]}
                    <span className="chip">{list.length}</span>
                  </h2>
                  {list.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                      {empty}
                    </p>
                  ) : (
                    list.map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        now={now}
                        flash={flashing.has(order.id)}
                        busy={busy.has(order.id)}
                        error={errors[order.id]}
                        onAdvance={advance}
                        onCancel={cancel}
                        onPaid={markPaid}
                      />
                    ))
                  )}
                </section>
              );
            })}
          </div>

          <section aria-labelledby="done-heading">
            <h2 id="done-heading" className="text-base font-bold">
              <button
                type="button"
                onClick={() => setShowDone((open) => !open)}
                aria-expanded={showDone}
                className="flex min-h-11 w-full items-center gap-2 text-left"
              >
                <ChevronDown className={`size-4 transition-transform ${showDone ? "" : "-rotate-90"}`} aria-hidden />
                Served and cancelled today
                <span className="chip">{finished.length}</span>
              </button>
            </h2>
            {showDone && (
              <div className="mt-2 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {finished.length === 0 ? (
                  <p className="text-sm text-muted">Nothing here yet.</p>
                ) : (
                  finished.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      now={now}
                      flash={false}
                      busy={busy.has(order.id)}
                      error={errors[order.id]}
                      onAdvance={advance}
                      onCancel={cancel}
                      onPaid={markPaid}
                    />
                  ))
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-4 py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 text-2xl font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function paymentChip(order: Order) {
  if (order.payment_status === "paid")
    return {
      text: "Paid online",
      tone: "bg-green-50 text-veg border-green-200"
    };
  if (order.payment_status === "failed")
    return {
      text: "Payment failed",
      tone: "bg-red-50 text-nonveg border-red-200"
    };
  if (order.payment_status === "refunded") return { text: "Refunded", tone: "" };
  if (order.payment_method === "online")
    return {
      text: "Payment pending",
      tone: "bg-amber-50 text-amber-900 border-amber-300"
    };
  return {
    text: "Counter, unpaid",
    tone: "bg-amber-50 text-amber-900 border-amber-300"
  };
}

type CardProps = {
  order: Order;
  now: number;
  flash: boolean;
  busy: boolean;
  error: string | undefined;
  onAdvance: (order: Order) => void;
  onCancel: (order: Order) => void;
  onPaid: (order: Order) => void;
};

function OrderCard({ order, now, flash, busy, error, onAdvance, onCancel, onPaid }: CardProps) {
  const [confirming, setConfirming] = useState(false);
  const next = nextStatus(order.status);
  const closed = order.status === "served" || order.status === "cancelled";
  const minutes = Math.max(0, Math.floor((now - new Date(order.created_at).getTime()) / 60_000));
  const payment = paymentChip(order);
  const counterUnpaid =
    order.payment_method === "counter" && order.payment_status !== "paid" && order.status !== "cancelled";

  return (
    <article
      aria-label={`Order ${orderLabel(order.number)}, ${placeName(order.table_label, order.pickup)}`}
      className={`card space-y-3 p-4 transition-shadow duration-500 ${flash ? "ring-2 ring-accent" : ""} ${order.status === "cancelled" ? "opacity-70" : ""}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-bold leading-tight">
            {orderLabel(order.number)}{" "}
            <span className="font-semibold text-muted">{placeName(order.table_label, order.pickup)}</span>
          </p>
          {order.pickup && <p className="text-sm font-semibold text-accent">Pickup at the counter</p>}
          {order.guest_name && <p className="truncate text-sm text-muted">{order.guest_name}</p>}
        </div>
        <p className="shrink-0 text-sm font-medium tabular-nums text-muted">
          {closed
            ? order.status === "served"
              ? finishedName(order.pickup)
              : statusNames[order.status]
            : `${minutes} min`}
        </p>
      </header>

      <ul className="space-y-1.5">
        {order.order_items.map((item) => (
          <li key={item.id} className="flex items-start gap-2 text-[15px]">
            <VegMark veg={item.veg} className="mt-1" />
            <span className="min-w-0 flex-1 break-words">
              {item.name}
              {item.choices && <span className="block text-sm font-semibold text-ink/80">{item.choices}</span>}
            </span>
            <span className="font-semibold tabular-nums">x {item.quantity}</span>
          </li>
        ))}
      </ul>

      {order.note && (
        <p className="overflow-hidden rounded-xl bg-amber-50 break-words px-3 py-2 text-sm font-medium text-amber-950 ring-1 ring-amber-300">
          <span className="font-bold">Note: </span>
          {order.note}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip ${payment.tone}`}>{payment.text}</span>
        {order.offer_text && <span className="chip">{order.offer_text}</span>}
        <span className="ml-auto text-base font-bold tabular-nums">{formatPaise(order.total_paise)}</span>
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-nonveg">
          {error}
        </p>
      )}

      {confirming ? (
        <div className="space-y-2 rounded-xl bg-soft p-3">
          <p className="text-sm font-medium">Cancel {orderLabel(order.number)}? The guest will see it as cancelled.</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                onCancel(order);
              }}
              className="btn btn-ink flex-1"
            >
              Yes, cancel it
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="btn btn-ghost flex-1">
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {next && (
            <button type="button" disabled={busy} onClick={() => onAdvance(order)} className="btn btn-primary flex-1">
              {next === "served" && order.pickup ? "Mark collected" : actionLabel[next]}
            </button>
          )}
          {counterUnpaid && (
            <button type="button" disabled={busy} onClick={() => onPaid(order)} className="btn btn-ghost">
              Mark paid
            </button>
          )}
          {!closed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(true)}
              className="btn btn-ghost btn-small min-h-11 text-nonveg"
            >
              Cancel
            </button>
          )}
        </div>
      )}
    </article>
  );
}
