import { z } from "zod";
import { type PaidVia, paidVias } from "@/lib/payments";

/**
 * Pure rules for the owner's chain view: which periods it shows, which outlets it reads, what one outlet's summary
 * looks like and the totals across outlets. No network, no database.
 */

export const chainPeriods = [1, 7, 30] as const;
export type ChainPeriod = (typeof chainPeriods)[number];

/** The period in days from a query value, today by default. */
export function chainPeriodFrom(value: unknown): ChainPeriod {
  const days = Number(value);
  return (chainPeriods as readonly number[]).includes(days) ? (days as ChainPeriod) : 1;
}

export function chainPeriodText(days: ChainPeriod) {
  return days === 1 ? "Today" : `Last ${days} days`;
}

/** The shared secret every outlet in a chain has, at least 32 characters, or null when the chain view is off. */
export function chainSecretFrom(value: string | undefined) {
  const secret = (value ?? "").trim();
  return secret.length >= 32 && secret.length <= 256 ? secret : null;
}

export type ChainOutlet = { name: string; url: string };

const localHost = /^(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)$/;

/** An outlet's address: https, or http on this computer for testing. Only the origin is kept. */
function outletUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 200) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === "https:" || (url.protocol === "http:" && localHost.test(url.hostname))) return url.origin;
  } catch {
    // Not an address.
  }
  return null;
}

/**
 * The other outlets this one reads, from CHAIN_OUTLETS: a JSON list like [{"name": "Indiranagar", "url":
 * "https://indiranagar.example.com"}]. Bad entries and repeats are left out; at most 50.
 */
export function parseChainOutlets(text: string | undefined): ChainOutlet[] {
  if (!text?.trim()) return [];
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const outlets: ChainOutlet[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const { name, url } = entry as { name?: unknown; url?: unknown };
    const origin = outletUrl(url);
    const label = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    if (!origin || !label || seen.has(origin)) continue;
    seen.add(origin);
    outlets.push({ name: label, url: origin });
    if (outlets.length === 50) break;
  }
  return outlets;
}

const count = z.number().int().min(0);
const paise = z.number().int().min(0);
const modeSchema = z.object({ count, total: paise });

/** What chain_summary returns (supabase/migrations/20261221000020_chain_summary.sql). */
export const rawSummarySchema = z.object({
  name: z.string().max(200),
  open: z.boolean(),
  bills: z.object({ count, voided: count, total: paise }),
  paidVia: z.record(z.string(), modeSchema),
  orders: z.object({ count, cancelled: count }),
  kitchen: z.object({ placed: count, preparing: count, ready: count }),
  unpaid: z.object({ count, total: paise }),
  topDishes: z.array(z.object({ name: z.string().max(200), quantity: count })).max(20),
  lowStock: z
    .array(
      z.object({
        name: z.string().max(200),
        onHand: z.coerce.number(),
        reorderLevel: z.coerce.number(),
        unit: z.string().max(20)
      })
    )
    .max(50),
  lowStockCount: count,
  rating: z.object({ count, average: z.coerce.number().min(0).max(5).nullable() })
});

export type OutletSummary = z.infer<typeof rawSummarySchema> & {
  /** The name the chain view shows. */
  outlet: string;
  days: ChainPeriod;
  /** The first and last India dates the numbers cover. */
  from: string;
  to: string;
};

/** What /api/chain/summary sends: the database's sums plus the outlet's name and the dates they cover. */
export const outletSummarySchema = rawSummarySchema.extend({
  outlet: z.string().min(1).max(60),
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export type OutletResult =
  | { ok: true; url: string | null; summary: OutletSummary; sample?: boolean }
  | { ok: false; url: string; name: string; error: string };

type Mode = { count: number; total: number };

/**
 * The totals across outlets that answered, the payment split, the average rating and the best sellers, combined from
 * each outlet's top 10 (a dish that is 11th everywhere is left out).
 */
export function chainTotals(summaries: OutletSummary[]) {
  const byPaidVia = Object.fromEntries(paidVias.map((via) => [via, { count: 0, total: 0 }])) as Record<PaidVia, Mode>;
  const dishes = new Map<string, number>();
  let takings = 0;
  let bills = 0;
  let orders = 0;
  let cancelled = 0;
  let unpaid = 0;
  let ratings = 0;
  let stars = 0;
  for (const summary of summaries) {
    takings += summary.bills.total;
    bills += summary.bills.count;
    orders += summary.orders.count;
    cancelled += summary.orders.cancelled;
    unpaid += summary.unpaid.total;
    for (const via of paidVias) {
      const mode = summary.paidVia[via];
      if (!mode) continue;
      byPaidVia[via].count += mode.count;
      byPaidVia[via].total += mode.total;
    }
    for (const dish of summary.topDishes) dishes.set(dish.name, (dishes.get(dish.name) ?? 0) + dish.quantity);
    if (summary.rating.count > 0 && summary.rating.average !== null) {
      ratings += summary.rating.count;
      stars += summary.rating.average * summary.rating.count;
    }
  }
  return {
    outlets: summaries.length,
    takings,
    bills,
    orders,
    cancelled,
    unpaid,
    averageBill: bills > 0 ? Math.round(takings / bills) : 0,
    byPaidVia,
    topDishes: [...dishes]
      .map(([name, quantity]) => ({ name, quantity }))
      .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
      .slice(0, 5),
    rating: { count: ratings, average: ratings > 0 ? Math.round((stars / ratings) * 10) / 10 : null }
  };
}

/** The two sample outlets shown beside a single outlet on the showcase: its own numbers, scaled down and up. */
const sampleShapes = [
  { outlet: "Outlet 2 (sample)", scale: 0.7, stars: -0.3 },
  { outlet: "Outlet 3 (sample)", scale: 1.25, stars: 0.2 }
] as const;

/**
 * Sample outlets made from one outlet's own numbers, so the chain view can be shown with a single outlet. Nothing is
 * made up: every count and amount is this outlet's, scaled, and a period with no orders stays empty.
 */
export function sampleOutlets(own: OutletSummary): OutletSummary[] {
  return sampleShapes.map(({ outlet, scale, stars }) => {
    const times = (value: number) => Math.round(value * scale);
    const scaled = (mode: Mode) => ({ count: times(mode.count), total: times(mode.total) });
    const average =
      own.rating.average === null ? null : Math.min(5, Math.max(1, Math.round((own.rating.average + stars) * 10) / 10));
    return {
      ...own,
      outlet,
      bills: { count: times(own.bills.count), voided: times(own.bills.voided), total: times(own.bills.total) },
      paidVia: Object.fromEntries(Object.entries(own.paidVia).map(([via, mode]) => [via, scaled(mode)])),
      orders: { count: times(own.orders.count), cancelled: times(own.orders.cancelled) },
      kitchen: {
        placed: times(own.kitchen.placed),
        preparing: times(own.kitchen.preparing),
        ready: times(own.kitchen.ready)
      },
      unpaid: scaled(own.unpaid),
      topDishes: own.topDishes.map((dish) => ({ name: dish.name, quantity: times(dish.quantity) })),
      lowStock: [],
      lowStockCount: 0,
      rating: {
        count: times(own.rating.count),
        average: average === null || times(own.rating.count) === 0 ? null : average
      }
    };
  });
}
