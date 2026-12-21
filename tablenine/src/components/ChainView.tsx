import { ExternalLink, Star } from "lucide-react";
import Link from "next/link";
import {
  type ChainPeriod,
  chainPeriods,
  chainPeriodText,
  chainTotals,
  type OutletResult,
  type OutletSummary
} from "@/lib/chain-report";
import { formatPaise } from "@/lib/core";
import { paidVias, paidViaText } from "@/lib/payments";
import { type StockUnit, stockAmount } from "@/lib/stock";

type Props = {
  days: ChainPeriod;
  results: OutletResult[];
  /** Where the period pills point: the owner's page, or the public staff view's Outlets tab. */
  base: "/admin/chain" | "/staff-view?tab=outlets";
};

function periodHref(base: Props["base"], period: ChainPeriod) {
  if (period === 1) return base;
  return `${base}${base.includes("?") ? "&" : "?"}days=${period}`;
}

/** Shown while the outlets load. */
export function ChainSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="h-11 w-72 animate-pulse rounded-full bg-line" />
      <div className="h-28 animate-pulse rounded-2xl bg-line" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-56 animate-pulse rounded-2xl bg-line" />
        <div className="h-56 animate-pulse rounded-2xl bg-line" />
      </div>
    </div>
  );
}

/** The chain view: totals across outlets, then each outlet, how guests paid, best sellers and what is running low. */
export function ChainView({ days, results, base }: Props) {
  const answered = results.flatMap((result) => (result.ok ? [result] : []));
  const missing = results.flatMap((result) => (result.ok ? [] : [result]));
  const totals = chainTotals(answered.map((result) => result.summary));
  const ranked = answered.toSorted((a, b) => b.summary.bills.total - a.summary.bills.total);
  const low = answered.filter((result) => result.summary.lowStockCount > 0);
  const samples = answered.some((result) => result.sample);
  const portal = base === "/admin/chain";

  return (
    <>
      <nav aria-label="Period" className="flex flex-wrap gap-1">
        {chainPeriods.map((period) => (
          <Link
            key={period}
            href={periodHref(base, period)}
            aria-current={period === days ? "page" : undefined}
            className={`flex min-h-11 items-center rounded-full px-4 text-sm font-medium ${period === days ? "bg-ink text-white" : "text-muted hover:bg-white"}`}
          >
            {chainPeriodText(period)}
          </Link>
        ))}
      </nav>

      {samples && (
        <p className="rounded-xl border border-line bg-white p-3 text-sm text-muted">
          Outlet 2 and Outlet 3 are samples made from this outlet's own numbers, to show how several outlets look
          together. In your chain, every outlet sends its own numbers.
        </p>
      )}

      {missing.length > 0 && (
        <div className="rounded-xl border border-line bg-white p-3 text-sm" role="alert">
          <p className="font-semibold text-nonveg">
            {missing.length === 1 ? "1 outlet" : `${missing.length} outlets`} didn't answer, so the totals leave{" "}
            {missing.length === 1 ? "it" : "them"} out.
          </p>
          <ul className="mt-1 space-y-1 text-muted">
            {missing.map((outlet) => (
              <li key={`${outlet.url}-${outlet.name}`}>
                <span className="font-medium text-ink">{outlet.name}:</span> {outlet.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="totals" className="card space-y-4 p-4 sm:p-5">
        <h2 id="totals" className="text-lg font-semibold">
          {chainPeriodText(days)}, {totals.outlets === 1 ? "1 outlet" : `all ${totals.outlets} outlets`}
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Stat name="Takings" value={formatPaise(totals.takings)} />
          <Stat name="Bills" value={String(totals.bills)} />
          <Stat name="Orders" value={String(totals.orders)} />
          <Stat name="Average bill" value={formatPaise(totals.averageBill)} />
        </dl>
        <p className="text-sm text-muted">
          Unpaid right now: {formatPaise(totals.unpaid)}.{" "}
          {totals.rating.average === null
            ? "No guest ratings in this period."
            : `Guest rating ${totals.rating.average.toFixed(1)} of 5 from ${totals.rating.count} ${totals.rating.count === 1 ? "rating" : "ratings"}.`}
        </p>
      </section>

      <section aria-labelledby="by-outlet" className="space-y-3">
        <h2 id="by-outlet" className="text-lg font-semibold">
          By outlet
        </h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {ranked.map(({ url, summary, sample }) => (
            <OutletCard key={url ?? summary.outlet} url={url} summary={summary} days={days} links={portal && !sample} />
          ))}
        </ul>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="modes" className="card space-y-3 p-4 sm:p-5">
          <h2 id="modes" className="text-lg font-semibold">
            Paid by, all outlets
          </h2>
          <ul className="divide-y divide-line text-sm">
            {paidVias.map((via) => (
              <li key={via} className="flex justify-between gap-3 py-2">
                <span>
                  {paidViaText(via)} <span className="text-muted">({totals.byPaidVia[via].count})</span>
                </span>
                <span className="font-semibold tabular-nums">{formatPaise(totals.byPaidVia[via].total)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="dishes" className="card space-y-3 p-4 sm:p-5">
          <h2 id="dishes" className="text-lg font-semibold">
            Best sellers, all outlets
          </h2>
          {totals.topDishes.length === 0 ? (
            <p className="text-sm text-muted">No orders in this period yet.</p>
          ) : (
            <ol className="divide-y divide-line text-sm">
              {totals.topDishes.map((dish) => (
                <li key={dish.name} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0 break-words">{dish.name}</span>
                  <span className="font-semibold tabular-nums">{dish.quantity}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section aria-labelledby="low" className="card space-y-3 p-4 sm:p-5">
        <h2 id="low" className="text-lg font-semibold">
          Running low
        </h2>
        {low.length === 0 ? (
          <p className="text-sm text-muted">No outlet has stock below its low stock level.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {low.map(({ url, summary }) => (
              <li key={url ?? summary.outlet}>
                <p className="font-semibold">
                  {summary.outlet}{" "}
                  <span className="font-normal text-muted">
                    ({summary.lowStockCount} {summary.lowStockCount === 1 ? "item" : "items"})
                  </span>
                </p>
                <p className="mt-0.5 text-muted">
                  {summary.lowStock
                    .slice(0, 6)
                    .map((item) => `${item.name} ${stockAmount(item.onHand, item.unit as StockUnit)}`)
                    .join(", ")}
                  {summary.lowStockCount > 6 && `, and ${summary.lowStockCount - 6} more`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function OutletCard({
  url,
  summary,
  days,
  links
}: {
  url: string | null;
  summary: OutletSummary;
  days: ChainPeriod;
  links: boolean;
}) {
  const average = summary.bills.count > 0 ? Math.round(summary.bills.total / summary.bills.count) : 0;
  const waiting = summary.kitchen.placed + summary.kitchen.preparing + summary.kitchen.ready;
  return (
    <li className="card space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-base font-semibold">{summary.outlet}</h3>
        <span className={`chip ${summary.open ? "text-veg" : "text-nonveg"}`}>
          {summary.open ? "Taking orders" : "Orders paused"}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <Pair name={days === 1 ? "Takings today" : "Takings"} value={formatPaise(summary.bills.total)} />
        <Pair name="Bills" value={String(summary.bills.count)} />
        <Pair name="Orders" value={String(summary.orders.count)} />
        <Pair name="Average bill" value={formatPaise(average)} />
        <Pair name="In the kitchen now" value={String(waiting)} />
        <Pair name="Unpaid now" value={formatPaise(summary.unpaid.total)} />
        <div>
          <dt className="text-muted">Rating</dt>
          <dd className="flex items-center gap-1 font-semibold tabular-nums">
            {summary.rating.average === null ? (
              <span className="font-normal text-muted">None yet</span>
            ) : (
              <>
                <Star className="size-4 fill-current text-amber-500" aria-hidden />
                {summary.rating.average.toFixed(1)}
                <span className="font-normal text-muted">({summary.rating.count})</span>
              </>
            )}
          </dd>
        </div>
        <Pair name="Cancelled" value={String(summary.orders.cancelled)} />
      </dl>
      {!links ? null : url ? (
        <a
          href={`${url}/admin/dashboard`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline"
        >
          Open its staff portal
          <ExternalLink className="size-4" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : (
        <Link href="/admin/dashboard" className="inline-flex min-h-11 items-center text-sm font-semibold underline">
          This outlet's dashboard
        </Link>
      )}
    </li>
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

function Pair({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{name}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
