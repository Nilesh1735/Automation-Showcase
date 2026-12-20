"use client";

import { Bell, BellOff, ChevronDown, Pause, Play, Printer, ReceiptText } from "lucide-react";
import NextLink from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { VegMark } from "@/components/VegMark";
import { orderColumns } from "@/lib/columns";
import {
  choiceLines,
  finishedName,
  formatPaise,
  nextStatus,
  type OrderStatus,
  orderLabel,
  placeName,
  statusNames
} from "@/lib/core";
import type { Order } from "@/lib/data";
import {
  defaultKotPrinter,
  type KotPrint,
  type KotPrinter,
  type KotState,
  kotPrinterKey,
  kotStates,
  ordersToAutoPrint,
  readKotPrinter
} from "@/lib/kot";
import { pauseNotice } from "@/lib/pause";
import type { ReceiptPaper } from "@/lib/receipt-print";
import {
  type DeskPaidVia,
  deskPaidVias,
  paidViaText,
  staffCanMarkPaid,
  staffPaymentText,
  type Tone
} from "@/lib/payments";
import { browserClient } from "@/lib/supabase/browser";
import { markPaidAction, setAcceptingOrdersAction, setOrderStatusAction } from "../../actions";
import { recordKotAction } from "../../kot-actions";
import { mergeChanged } from "./merge";
import { needsRinging, playAlarm, playNewOrder, ringEveryMs, savedSoundOn, soundKey } from "./sounds";
import { startOfTodayIST } from "./today";
import { useKotPrint } from "./useKotPrint";

type Props = {
  initialOrders: Order[];
  initialAccepting: boolean;
  initialRoomsAccepting: boolean;
  hasRooms: boolean;
  canPause: boolean;
  /** Owners, managers and the front desk take payments; the kitchen doesn't. */
  canTakePayment: boolean;
  /** The kitchen's screen: automatic KOT printing is always on there. */
  kitchen: boolean;
  /** The kitchen's and the front desk's screens can't switch the sound off. */
  soundLocked: boolean;
  /** The front desk and managers hear a bigger sound once when a new order comes in. */
  newOrderSound: boolean;
  renderedAt: number;
};
type PauseArea = "restaurant" | "rooms";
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

/** Live updates that arrive together are fetched together: after 1.5 s of quiet, and at most 3 s after the first. */
const coalesceMs = 1500;
const maxWaitMs = 3000;
/** More changed orders than this at once, and the whole day is fetched instead. */
const maxChangedFetch = 25;
/** While live updates work, the full list is fetched only every 2 minutes as a safety net. */
const livePollMs = 120_000;

export function OrdersBoard({
  initialOrders,
  initialAccepting,
  initialRoomsAccepting,
  hasRooms,
  canPause,
  canTakePayment,
  kitchen,
  soundLocked,
  newOrderSound,
  renderedAt
}: Props) {
  const [orders, setOrders] = useState(initialOrders);
  const [now, setNow] = useState(renderedAt);
  const [link, setLink] = useState<Link>("connecting");
  const [soundOn, setSoundOn] = useState(soundLocked);
  /** Browsers only play sound after a tap or key press on the page. */
  const [soundReady, setSoundReady] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [flashing, setFlashing] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [accepting, setAccepting] = useState<Record<PauseArea, boolean>>({
    restaurant: initialAccepting,
    rooms: initialRoomsAccepting
  });
  const [printer, setPrinter] = useState<KotPrinter>(defaultKotPrinter);
  const [kots, setKots] = useState<Map<string, KotState>>(new Map());
  const [kotsLoaded, setKotsLoaded] = useState(false);
  const askedKot = useRef(new Set<string>());
  const kotPrint = useKotPrint();
  const [pauseError, setPauseError] = useState("");
  const [showDone, setShowDone] = useState(false);

  const known = useRef(new Set(initialOrders.map((order) => order.id)));
  const pending = useRef(0);
  const soundWanted = useRef(soundLocked);
  const audio = useRef<AudioContext | null>(null);
  const reducedMotion = useRef(false);
  const requestId = useRef(0);
  const timeouts = useRef(new Set<number>());
  const soundButton = useRef<HTMLButtonElement>(null);
  const [lastOk, setLastOk] = useState<Date | null>(null);

  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPrinter(readKotPrinter(window.localStorage.getItem(kotPrinterKey), kitchen));
    const pendingTimeouts = timeouts.current;
    let armed = false;
    const saved = savedSoundOn(window.localStorage.getItem(soundKey), soundLocked);
    soundWanted.current = saved;
    setSoundOn(saved);
    // Browsers only allow sound after a tap or key press, so the alarm starts working with the first one.
    const enable = (event: Event) => {
      if (soundButton.current?.contains(event.target as Node)) return;
      disarm();
      audio.current ??= new AudioContext();
      void audio.current.resume();
      setSoundReady(true);
    };
    const disarm = () => {
      if (!armed) return;
      armed = false;
      window.removeEventListener("pointerdown", enable, true);
      window.removeEventListener("keydown", enable, true);
    };
    if (saved) {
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
  }, [kitchen, soundLocked]);

  const ring = useCallback((sound: (context: AudioContext) => void = playAlarm) => {
    if (!soundWanted.current || !audio.current) return;
    if (audio.current.state === "suspended") void audio.current.resume();
    sound(audio.current);
  }, []);

  const announce = useCallback(
    (fresh: Order[]) => {
      const labels = fresh
        .map((order) => `${orderLabel(order.number)} for ${placeName(order.table_label, order.pickup, order.room)}`)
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
      ring(newOrderSound ? playNewOrder : playAlarm);
    },
    [ring, newOrderSound]
  );

  /** Today's kitchen tickets. Without the print log (an older database), the board works as before, with no KOTs. */
  const loadKots = useCallback(async () => {
    try {
      const result = await browserClient()
        .from("kot_prints")
        .select("order_id, auto, printed_at")
        .gte("printed_at", startOfTodayIST());
      if (result.error || !result.data) return;
      setKots(kotStates(result.data as KotPrint[]));
      setKotsLoaded(true);
    } catch {
      // Tried again with the next refresh.
    }
  }, []);

  const lastFull = useRef(0);
  const changed = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (pending.current > 0) return;
    const id = ++requestId.current;
    changed.current.clear();
    lastFull.current = Date.now();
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
    void loadKots();
  }, [announce, loadKots]);

  /** Fetches only the orders that live updates said changed, and merges them in. */
  const refreshChanged = useCallback(async () => {
    const ids = [...changed.current];
    if (ids.length === 0 || pending.current > 0) return;
    if (ids.length > maxChangedFetch) return refresh();
    changed.current.clear();
    const fullBefore = requestId.current;
    const requeue = () => {
      for (const orderId of ids) changed.current.add(orderId);
    };
    let rows: Order[] | null = null;
    try {
      const result = await browserClient().from("orders").select(orderColumns).in("id", ids);
      rows = result.error ? null : (result.data as unknown as Order[] | null);
    } catch {
      rows = null;
    }
    if (requestId.current !== fullBefore) return;
    if (!rows) {
      requeue();
      setLink("down");
      return;
    }
    if (pending.current > 0) return requeue();
    setLink("live");
    setLastOk(new Date());
    const today = startOfTodayIST();
    const fresh = rows.filter(
      (order) => !known.current.has(order.id) && Date.parse(order.created_at) >= Date.parse(today)
    );
    for (const order of rows) known.current.add(order.id);
    setOrders((list) => mergeChanged(list, ids, rows ?? [], today));
    setNow(Date.now());
    if (fresh.length > 0) announce(fresh);
  }, [announce, refresh]);

  useEffect(() => {
    const supabase = browserClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let firstAt = 0;
    let full = false;
    let subscribed = false;
    let kotTimer: number | undefined;
    const schedule = (orderId?: unknown) => {
      if (typeof orderId === "string") changed.current.add(orderId);
      else full = true;
      clearTimeout(timer);
      firstAt ||= Date.now();
      const wait = Math.max(0, Math.min(coalesceMs, firstAt + maxWaitMs - Date.now()));
      timer = setTimeout(() => {
        firstAt = 0;
        const runFull = full;
        full = false;
        void (runFull ? refresh() : refreshChanged());
      }, wait);
    };
    const channel = supabase
      .channel("kitchen-orders")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        (payload: { new?: { id?: unknown }; old?: { id?: unknown } }) => schedule(payload.new?.id ?? payload.old?.id)
      )
      .subscribe((status: string) => {
        subscribed = status === "SUBSCRIBED";
        if (status === "SUBSCRIBED") {
          setLink("live");
          schedule();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setLink("down");
      });
    // Tickets printed on other devices. A channel of its own: on a database without the print log, Realtime refuses
    // it, and that must never stop the orders updating.
    const kotChannel = supabase
      .channel("kitchen-kots")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "kot_prints" }, () => {
        window.clearTimeout(kotTimer);
        kotTimer = window.setTimeout(() => void loadKots(), 800);
      })
      .subscribe();
    const poll = window.setInterval(() => {
      if (Date.now() - lastFull.current >= (subscribed ? livePollMs : 30_000)) void refresh();
    }, 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const onFocus = () => {
      if (Date.now() - lastFull.current >= 10_000) void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      window.clearTimeout(kotTimer);
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
      void supabase.removeChannel(kotChannel);
    };
  }, [refresh, refreshChanged, loadKots]);

  const waiting = needsRinging(orders);

  // A new order keeps ringing until someone starts preparing it or cancels it.
  useEffect(() => {
    if (!waiting || !soundOn || !soundReady) return;
    const repeat = window.setInterval(() => ring(), ringEveryMs);
    return () => window.clearInterval(repeat);
  }, [waiting, soundOn, soundReady, ring]);

  function toggleSound() {
    if (soundLocked) return;
    const turnOn = !soundOn;
    if (turnOn) {
      audio.current ??= new AudioContext();
      void audio.current.resume();
      playAlarm(audio.current);
      setSoundReady(true);
    }
    soundWanted.current = turnOn;
    setSoundOn(turnOn);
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
      // Usually a page opened before TableNine was last updated, or a dropped connection.
      message = "That didn't save. Reload the page and try again.";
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
  const markPaid = (order: Order, inCash = false, via?: DeskPaidVia) =>
    void change(
      order,
      inCash
        ? { payment_status: "paid", payment_method: "counter", paid_via: "cash" }
        : { payment_status: "paid", ...(via ? { paid_via: via } : {}) },
      () => markPaidAction(order.id, inCash, via)
    );

  async function togglePause(area: PauseArea) {
    const next = !accepting[area];
    setAccepting((current) => ({ ...current, [area]: next }));
    setPauseError("");
    try {
      const result = await setAcceptingOrdersAction(next, area);
      if (result.error) throw new Error(result.error);
    } catch {
      setAccepting((current) => ({ ...current, [area]: !next }));
      setPauseError("That didn't save. Reload the page and try again.");
    }
  }

  const { print: printTicket } = kotPrint;

  /** Records a ticket and prints it here. If the log can't be reached, the kitchen still gets its ticket. */
  async function printKot(order: Order) {
    setErrors((current) => ({ ...current, [order.id]: "" }));
    let copy = (kots.get(order.id)?.copies ?? 0) + 1;
    let problem = "";
    try {
      const result = await recordKotAction(order.id, false);
      if (result.error) problem = result.error;
      else if (result.copy > 0) copy = result.copy;
    } catch {
      problem = "The ticket wasn't saved in the print log.";
    }
    const printedAt = new Date().toISOString();
    if (!problem) setKots((current) => new Map(current).set(order.id, { copies: copy, lastAt: printedAt }));
    else setErrors((current) => ({ ...current, [order.id]: `${problem} It printed anyway.` }));
    printTicket({ order, copy, printedAt }, printer.paper);
  }

  // The kitchen printer: new orders print here by themselves, once each, however many screens are open.
  useEffect(() => {
    if (!printer.auto || !kotsLoaded) return;
    for (const order of ordersToAutoPrint(orders, kots, askedKot.current)) {
      askedKot.current.add(order.id);
      void recordKotAction(order.id, true)
        .then((result) => {
          if (result.error || result.copy < 1) return;
          const printedAt = new Date().toISOString();
          setKots((current) => new Map(current).set(order.id, { copies: result.copy, lastAt: printedAt }));
          printTicket({ order, copy: result.copy, printedAt }, printer.paper);
        })
        .catch(() => askedKot.current.delete(order.id));
    }
  }, [orders, kots, kotsLoaded, printer, printTicket]);

  const notice = pauseNotice(accepting, hasRooms, canPause);
  const live = orders.filter((order) => order.status !== "cancelled");
  const inKitchen = orders.filter((order) => order.status === "placed" || order.status === "preparing").length;
  const sales = live.reduce((sum, order) => sum + order.total_paise, 0);
  const unpaid = orders.filter(staffCanMarkPaid).length;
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
        {soundLocked ? (
          <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-white px-3 text-sm font-medium">
            <Bell className="size-4" aria-hidden />
            Sound on
          </span>
        ) : (
          <button
            type="button"
            ref={soundButton}
            onClick={toggleSound}
            aria-pressed={soundOn}
            className="btn btn-ghost"
          >
            {soundOn ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
            {soundOn ? "Sound on" : "Sound off"}
          </button>
        )}
        <NextLink href="/admin/printer" className="btn btn-ghost btn-small min-h-11">
          <Printer className="size-4" aria-hidden />
          {printer.auto ? `KOT printer on, ${printer.paper} mm` : "KOT printer"}
        </NextLink>
        {canPause && (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {(hasRooms ? (["restaurant", "rooms"] as const) : (["restaurant"] as const)).map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => void togglePause(area)}
                aria-pressed={!accepting[area]}
                className="btn btn-ghost"
              >
                {accepting[area] ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                {pauseLabel(area, accepting[area], hasRooms)}
              </button>
            ))}
          </div>
        )}
      </div>
      {kotPrint.node}

      {soundOn && !soundReady && (
        <p className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          Tap anywhere on this screen once to turn on the order alarm. Browsers only play sound after a tap.
        </p>
      )}
      {soundOn && soundReady && waiting && (
        <p className="text-sm font-medium text-muted">
          Ringing every {ringEveryMs / 1000} seconds until each new order is started or cancelled.
        </p>
      )}
      {pauseError && (
        <p role="alert" className="text-sm font-medium text-nonveg">
          {pauseError}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
        >
          {notice}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Orders today" value={String(orders.length)} />
        <Stat label="In the kitchen now" value={String(inKitchen)} />
        <Stat label="Sales today" value={formatPaise(sales)} />
        <Stat label="Not paid yet" value={String(unpaid)} />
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
                        onPrintKot={printKot}
                        billPaper={printer.paper}
                        canTakePayment={canTakePayment}
                        kot={kots.get(order.id)}
                        canSendBill={canPause}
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
                Served, collected or cancelled today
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
                      onPrintKot={printKot}
                      billPaper={printer.paper}
                      canTakePayment={canTakePayment}
                      kot={kots.get(order.id)}
                      canSendBill={canPause}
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

function pauseLabel(area: PauseArea, open: boolean, hasRooms: boolean) {
  if (!hasRooms) return open ? "Pause new orders" : "Resume new orders";
  if (area === "rooms") return open ? "Pause room orders" : "Resume room orders";
  return open ? "Pause restaurant orders" : "Resume restaurant orders";
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-4 py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 text-2xl font-bold tabular-nums">{value}</dd>
    </div>
  );
}

const chipTone: Record<Tone, string> = {
  paid: "bg-green-50 text-veg border-green-200",
  waiting: "bg-amber-50 text-amber-900 border-amber-300",
  alert: "bg-red-50 text-nonveg border-red-200",
  plain: ""
};

/** The kitchen can't take payments, so it isn't asked to check the UPI app; it only sees that the guest says paid. */
function paymentChip(order: Order, canTakePayment: boolean) {
  if (!canTakePayment && order.payment_method === "upi" && order.payment_status === "pending") {
    return { text: "UPI, guest says paid", tone: chipTone.waiting };
  }
  const { text, tone } = staffPaymentText(order);
  return { text, tone: chipTone[tone] };
}

type CardProps = {
  order: Order;
  canSendBill: boolean;
  canTakePayment: boolean;
  now: number;
  flash: boolean;
  busy: boolean;
  error: string | undefined;
  onAdvance: (order: Order) => void;
  onCancel: (order: Order) => void;
  onPaid: (order: Order, inCash?: boolean, via?: DeskPaidVia) => void;
  onPrintKot: (order: Order) => void;
  /** The roll this device's printer uses, for Print bill. */
  billPaper: ReceiptPaper;
  kot: KotState | undefined;
};

function OrderCard({
  order,
  now,
  flash,
  busy,
  error,
  onAdvance,
  onCancel,
  onPaid,
  onPrintKot,
  billPaper,
  kot,
  canSendBill,
  canTakePayment
}: CardProps) {
  const [confirming, setConfirming] = useState(false);
  const next = nextStatus(order.status);
  const closed = order.status === "served" || order.status === "cancelled";
  const minutes = Math.max(0, Math.floor((now - new Date(order.created_at).getTime()) / 60_000));
  const payment = paymentChip(order, canTakePayment);
  const canMarkPaid = canTakePayment && staffCanMarkPaid(order);
  const byUpi = canMarkPaid && order.payment_method === "upi";
  const guestSaysPaid = byUpi && order.payment_status === "pending";

  return (
    <article
      aria-label={`Order ${orderLabel(order.number)}, ${placeName(order.table_label, order.pickup, order.room)}`}
      className={`card space-y-3 p-4 transition-shadow duration-500 ${flash ? "ring-2 ring-accent" : ""} ${order.status === "cancelled" ? "opacity-70" : ""}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-bold leading-tight">
            {orderLabel(order.number)}{" "}
            <span className="font-semibold text-muted">{placeName(order.table_label, order.pickup, order.room)}</span>
          </p>
          {order.pickup && <p className="text-sm font-semibold text-accent">Pickup. The guest collects it.</p>}
          {order.guest_name && <p className="truncate text-sm text-muted">{order.guest_name}</p>}
        </div>
        <p className="shrink-0 text-sm font-medium tabular-nums text-muted">
          {closed
            ? order.status === "served"
              ? finishedName(order.pickup, order.room)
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
              {choiceLines(item.choices).map((line) => (
                <span key={line} className="block text-sm font-semibold text-ink/80">
                  {line}
                </span>
              ))}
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

      {guestSaysPaid ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-100 px-3 py-2 ring-2 ring-amber-400">
          <p className="min-w-0 flex-1 text-sm font-bold text-amber-950">
            Guest says paid {formatPaise(order.total_paise)} by UPI. Check your UPI app
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPaid(order)}
            className="btn btn-ink btn-small min-h-11"
          >
            Mark paid
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPaid(order, true)}
            className="btn btn-ghost btn-small min-h-11"
          >
            Paid in cash
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {!guestSaysPaid && <span className={`chip ${payment.tone}`}>{payment.text}</span>}
        {order.source === "staff" && <span className="chip">By staff</span>}
        {kot && (
          <span className="chip">
            KOT printed {new Date(kot.lastAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            {kot.copies > 1 ? `, ${kot.copies} copies` : ""}
          </span>
        )}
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
          {canMarkPaid && !guestSaysPaid && byUpi && (
            <button type="button" disabled={busy} onClick={() => onPaid(order)} className="btn btn-ghost">
              Paid by UPI
            </button>
          )}
          {canMarkPaid && !byUpi && (
            <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
              <legend className="float-left mr-2 p-0 text-sm font-medium text-muted">Paid by</legend>
              {deskPaidVias.map((via) => (
                <button
                  key={via}
                  type="button"
                  disabled={busy}
                  onClick={() => onPaid(order, false, via)}
                  className="btn btn-ghost btn-small min-h-11"
                >
                  {paidViaText(via)}
                </button>
              ))}
            </fieldset>
          )}
          {byUpi && !guestSaysPaid && (
            <button type="button" disabled={busy} onClick={() => onPaid(order, true)} className="btn btn-ghost">
              Paid in cash
            </button>
          )}
          {order.status !== "cancelled" && (
            <button type="button" onClick={() => onPrintKot(order)} className="btn btn-ghost btn-small min-h-11">
              <Printer className="size-4" aria-hidden />
              {kot ? "Reprint KOT" : "Print KOT"}
            </button>
          )}
          {canTakePayment && order.status !== "cancelled" && (
            <a
              href={`/admin/bill/${order.id}?paper=${billPaper}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-small min-h-11"
            >
              <ReceiptText className="size-4" aria-hidden />
              Print bill
            </a>
          )}
          {canSendBill && order.guest_id && order.status !== "cancelled" && (
            <a
              href={`/admin/bill-whatsapp/${order.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-small min-h-11"
            >
              Send bill on WhatsApp
            </a>
          )}
          {!closed &&
            canTakePayment &&
            (canSendBill ||
              (order.payment_status !== "paid" && order.payment_status !== "refunded" && !order.invoice_id)) && (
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
