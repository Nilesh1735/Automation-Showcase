import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChainSkeleton, ChainView } from "@/components/ChainView";
import { Logo } from "@/components/Logo";
import { chainResults, chainSamplesOn } from "@/lib/chain";
import { type ChainPeriod, chainPeriodFrom } from "@/lib/chain-report";
import { choiceLines, columnNames, formatPaise, type OrderStatus, placeName } from "@/lib/core";
import { type DiningTable, getMenu, type Order, orderColumns } from "@/lib/data";
import { staffViewPublic } from "@/lib/env";
import { staffPaymentText } from "@/lib/payments";
import { tableQrSvg } from "@/lib/qr";
import { serviceClient } from "@/lib/supabase/server";
import { startOfTodayIST } from "../admin/(portal)/orders/today";
import { AutoRefresh } from "./AutoRefresh";

export const metadata: Metadata = { title: "Staff view" };

const tabs = [
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["tables", "Tables"],
  ["outlets", "Outlets"]
] as const;
type Tab = (typeof tabs)[number][0];

const boardColumns: OrderStatus[] = ["placed", "preparing", "ready", "served"];

/**
 * A read-only copy of the staff portal for the showcase, so a visitor can watch the kitchen board without signing in.
 * Guests appear by initial only, notes and phone numbers are never shown, and nothing here can change anything.
 */
export default async function StaffView({ searchParams }: PageProps<"/staff-view">) {
  await connection();
  if (!staffViewPublic()) notFound();
  const { tab: requested, days } = await searchParams;
  // The Outlets tab shows sample outlets beside this one, never a real chain's numbers.
  const shown = tabs.filter(([id]) => id !== "outlets" || chainSamplesOn());
  const tab: Tab = shown.some(([id]) => id === requested) ? (requested as Tab) : "orders";

  return (
    <div className="min-h-dvh bg-soft">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/" aria-label="TableNine start page">
              <Logo />
            </Link>
            <div className="flex flex-wrap gap-2">
              <Link href="/" className="btn btn-ghost btn-small">
                Start page
              </Link>
              <Link href="/admin/login" className="btn btn-ink btn-small">
                Staff sign-in
              </Link>
            </div>
          </div>
          <p className="text-sm leading-relaxed text-muted">
            What the staff of a restaurant or cafe see, read-only. Staff sign in to move orders along and change the
            menu.
          </p>
          <nav aria-label="Staff view" className="flex flex-wrap gap-1">
            {shown.map(([id, label]) => (
              <Link
                key={id}
                href={`/staff-view?tab=${id}`}
                aria-current={tab === id ? "page" : undefined}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                  tab === id ? "bg-ink text-white" : "text-ink hover:bg-soft"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        {tab === "orders" && <OrdersBoard />}
        {tab === "menu" && <MenuList />}
        {tab === "tables" && <TableCodes />}
        {tab === "outlets" && (
          <section aria-labelledby="outlets" className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h1 id="outlets" className="text-2xl font-semibold tracking-tight text-ink">
                Outlets
              </h1>
              <p className="text-sm text-muted">
                What an owner with several outlets sees after signing in: every outlet's takings, orders and ratings in
                one place.
              </p>
            </div>
            <Suspense fallback={<ChainSkeleton />}>
              <Outlets days={chainPeriodFrom(days)} />
            </Suspense>
          </section>
        )}
      </main>
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function guestInitial(name: string) {
  const first = name.trim().charAt(0).toUpperCase();
  return /\p{L}/u.test(first) ? `${first}.` : "";
}

function payment(order: Order) {
  return staffPaymentText(order).text;
}

async function Outlets({ days }: { days: ChainPeriod }) {
  return <ChainView days={days} results={await chainResults(days)} base="/staff-view?tab=outlets" />;
}

async function OrdersBoard() {
  const { data, error } = await serviceClient()
    .from("orders")
    .select(orderColumns)
    .gte("created_at", startOfTodayIST())
    .neq("status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(60);
  const orders = (data ?? []) as unknown as Order[];
  return (
    <section aria-labelledby="board" className="flex flex-col gap-4">
      <AutoRefresh seconds={10} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 id="board" className="text-2xl font-semibold tracking-tight text-ink">
          Today&apos;s orders
        </h1>
        <p className="text-sm text-muted">
          Updates every few seconds. Place an order from a table or the counter to see it arrive.
        </p>
      </div>
      {error ? (
        <p className="text-sm text-nonveg" role="alert">
          The orders couldn&apos;t be loaded. They will try again in a moment.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {boardColumns.map((status) => {
            const inColumn = orders.filter((order) => order.status === status);
            return (
              <div key={status} className="flex flex-col gap-3">
                <h2 className="flex items-center justify-between text-sm font-semibold text-ink">
                  {columnNames[status]}
                  <span className="chip">{inColumn.length}</span>
                </h2>
                {inColumn.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                    No orders
                  </p>
                ) : (
                  inColumn.map((order) => <OrderCard key={order.number} order={order} />)
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function OrderCard({ order }: { order: Order }) {
  const initial = guestInitial(order.guest_name);
  return (
    <article className="card flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-lg font-semibold text-ink">
          #{String(order.number).padStart(3, "0")}{" "}
          <span className="text-muted">{placeName(order.table_label, order.pickup, order.room)}</span>
        </p>
        <time dateTime={order.created_at} className="text-sm text-muted">
          {timeFormat.format(new Date(order.created_at))}
        </time>
      </div>
      <ul className="flex flex-col gap-1 text-[15px] text-ink">
        {order.order_items.map((item) => (
          <li key={item.id} className="flex gap-2">
            <span className="font-semibold tabular-nums">{item.quantity}×</span>
            <span>
              {item.name}
              {choiceLines(item.choices).map((line) => (
                <span key={line} className="block text-sm text-muted">
                  {line}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-ink">{formatPaise(order.total_paise)}</span>
        <span className="chip">{payment(order)}</span>
        {order.offer_text && <span className="chip">First-visit offer</span>}
        {order.note && <span className="chip">Note for the kitchen</span>}
        {order.pickup && <span className="chip">Pickup</span>}
        {order.room && <span className="chip">Room</span>}
        {order.source === "staff" && <span className="chip">By staff</span>}
        {initial && <span className="text-muted">Guest {initial}</span>}
      </div>
    </article>
  );
}

async function MenuList() {
  const { categories, items } = await getMenu();
  return (
    <section aria-labelledby="menu" className="flex flex-col gap-6">
      <h1 id="menu" className="text-2xl font-semibold tracking-tight text-ink">
        Menu
      </h1>
      {categories.map((category) => {
        const inCategory = items.filter((item) => item.category_id === category.id);
        if (inCategory.length === 0) return null;
        return (
          <div key={category.id} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold text-ink">{category.name}</h2>
            <ul className="card divide-y divide-line">
              {inCategory.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="flex items-center gap-2 text-[15px] text-ink">
                    <span
                      className={`size-2.5 shrink-0 rounded-full ${item.veg ? "bg-veg" : "bg-nonveg"}`}
                      role="img"
                      aria-label={item.veg ? "Veg" : "Non-veg"}
                    />
                    {item.name}
                    {item.choices.length > 0 && (
                      <span className="text-sm text-muted">
                        ({item.choices.map((group) => group.name.toLowerCase()).join(", ")})
                      </span>
                    )}
                    {!item.available && <span className="chip">Sold out</span>}
                  </span>
                  <span className="font-semibold tabular-nums text-ink">{formatPaise(item.price_paise)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

async function TableCodes() {
  const { data } = await serviceClient()
    .from("dining_tables")
    .select("id, label, code, active, position, pickup, room")
    .eq("active", true)
    .order("position");
  const tables = await Promise.all(
    ((data ?? []) as DiningTable[]).map(async (table) => ({ table, svg: await tableQrSvg(table.code) }))
  );

  return (
    <section aria-labelledby="tables" className="flex flex-col gap-4">
      <div>
        <h1 id="tables" className="text-2xl font-semibold tracking-tight text-ink">
          Tables, counter and QR codes
        </h1>
        <p className="mt-1 text-sm text-muted">Scan a code with your phone to order from that table or the counter.</p>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {tables.map(({ table, svg }) => (
          <li key={table.id} className="card flex flex-col items-center gap-2 p-4">
            <div
              className="w-full max-w-40"
              role="img"
              aria-label={`QR code for ${placeName(table.label, table.pickup, table.room)}`}
              // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated on the server from our own table address
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <Link
              href={`/t/${table.code}`}
              className="text-[15px] font-semibold text-ink underline-offset-4 hover:underline"
            >
              {placeName(table.label, table.pickup, table.room)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
