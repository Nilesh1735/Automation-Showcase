import Link from "next/link";
import { Suspense } from "react";
import { dashboardData } from "@/lib/admin-data";
import { formatPaise } from "@/lib/core";
import { paidVias, paidViaText } from "@/lib/payments";
import { requireManager } from "@/lib/staff";
import { stockAmount } from "@/lib/stock";

export const metadata = { title: "Dashboard" };

const dayText = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-48 animate-pulse rounded-2xl bg-line" />
        <div className="h-48 animate-pulse rounded-2xl bg-line" />
      </div>
    </div>
  );
}

async function Dashboard() {
  await requireManager();
  const data = await dashboardData();
  const { report, kitchen, unpaid, rooms } = data;
  const average = report.count > 0 ? Math.round(report.total / report.count) : 0;
  const busiest = Math.max(...data.week.map((day) => day.total), 0);

  return (
    <>
      <section aria-labelledby="today" className="card space-y-4 p-4 sm:p-5">
        <h2 id="today" className="text-lg font-semibold">
          Today, {dayText(data.today, { day: "numeric", month: "short" })}
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Stat name="Takings" value={formatPaise(report.total)} />
          <Stat name="Bills" value={String(report.count)} />
          <Stat name="Orders" value={String(kitchen.orders)} />
          <Stat name="Average bill" value={formatPaise(average)} />
        </dl>
        {report.roomCharge > 0 && (
          <p className="text-sm text-muted">
            Food {formatPaise(report.subtotal - report.discount)} and rooms {formatPaise(report.roomCharge)}, before
            tax.
          </p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="now" className="card space-y-3 p-4 sm:p-5">
          <h2 id="now" className="text-lg font-semibold">
            Right now
          </h2>
          <ul className="divide-y divide-line text-sm">
            <Line href="/admin/orders" name="In the kitchen">
              {kitchen.placed} new, {kitchen.preparing} preparing, {kitchen.ready} ready
            </Line>
            <Line href="/admin/billing" name="Unpaid bills">
              {unpaid.places === 0
                ? "None"
                : `${formatPaise(unpaid.total)} at ${unpaid.places} ${unpaid.places === 1 ? "place" : "places"}`}
            </Line>
            {rooms.total > 0 && (
              <Line href="/admin/rooms" name="Rooms">
                {rooms.occupied} of {rooms.total} occupied
                {rooms.owed > 0 && `, ${formatPaise(rooms.owed)} owed so far`}
              </Line>
            )}
          </ul>
        </section>

        <section aria-labelledby="modes" className="card space-y-3 p-4 sm:p-5">
          <h2 id="modes" className="text-lg font-semibold">
            Paid today by
          </h2>
          <ul className="divide-y divide-line text-sm">
            {paidVias.map((via) => (
              <li key={via} className="flex justify-between gap-3 py-2">
                <span>
                  {paidViaText(via)} <span className="text-muted">({report.byPaidVia[via].count})</span>
                </span>
                <span className="font-semibold">{formatPaise(report.byPaidVia[via].total)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="dishes" className="card space-y-3 p-4 sm:p-5">
          <h2 id="dishes" className="text-lg font-semibold">
            Best sellers today
          </h2>
          {data.topDishes.length === 0 ? (
            <p className="text-sm text-muted">No orders yet today.</p>
          ) : (
            <ol className="divide-y divide-line text-sm">
              {data.topDishes.map((dish) => (
                <li key={dish.name} className="flex justify-between gap-3 py-2">
                  <span>{dish.name}</span>
                  <span className="font-semibold tabular-nums">{dish.quantity}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="low" className="card space-y-3 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="low" className="text-lg font-semibold">
              Running low
            </h2>
            <Link href="/admin/inventory" className="text-sm font-semibold underline">
              Stock
            </Link>
          </div>
          {data.lowStock.length === 0 ? (
            <p className="text-sm text-muted">Nothing is below its low stock level.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.lowStock.slice(0, 6).map((item) => (
                <li key={item.id} className="flex justify-between gap-3 py-2">
                  <span>{item.name}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">{stockAmount(item.on_hand, item.unit)}</span>
                    <span className="text-muted"> (low at {stockAmount(item.reorder_level, item.unit)})</span>
                  </span>
                </li>
              ))}
              {data.lowStock.length > 6 && (
                <li className="py-2 text-muted">and {data.lowStock.length - 6} more on the Stock page</li>
              )}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="week" className="card space-y-3 p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="week" className="text-lg font-semibold">
            Last 7 days
          </h2>
          <Link href="/admin/billing" className="text-sm font-semibold underline">
            Bills and day report
          </Link>
        </div>
        <ul className="divide-y divide-line text-sm">
          {data.week.toReversed().map((day) => (
            <li key={day.day} className="flex items-center justify-between gap-3 py-2">
              <span className="w-28 shrink-0">
                {dayText(day.day, { weekday: "short", day: "numeric", month: "short" })}
              </span>
              <span className="hidden h-2 flex-1 overflow-hidden rounded-full bg-soft sm:block" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-ink"
                  style={{ width: busiest > 0 ? `${Math.round((day.total / busiest) * 100)}%` : "0%" }}
                />
              </span>
              <span className="w-36 shrink-0 text-right tabular-nums">
                <span className="font-semibold">{formatPaise(day.total)}</span>
                <span className="text-muted">
                  {" "}
                  ({day.count} {day.count === 1 ? "bill" : "bills"})
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{name}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Line({ href, name, children }: { href: string; name: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex justify-between gap-3 py-2 hover:underline">
        <span className="text-muted">{name}</span>
        <span className="text-right font-medium">{children}</span>
      </Link>
    </li>
  );
}
