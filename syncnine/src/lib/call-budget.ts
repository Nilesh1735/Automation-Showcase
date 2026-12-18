import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Cloudflare limits how many outside calls (each Supabase query, each Meta request) one Worker run may make: 50 on
 * Workers Free, 10,000 on Workers Paid. Past it, every further call fails. worker.ts counts each run's calls here, so
 * long jobs (webhook deliveries, campaign batches) stop cleanly before the limit and carry on in the next run instead
 * of failing halfway. Set SUBREQUEST_LIMIT in wrangler.jsonc to the plan's limit.
 *
 * The store sits on globalThis because worker.ts and the Next.js bundle each get their own copy of this module.
 */
type Budget = { calls: number; limit: number };

const key = Symbol.for("syncnine.callBudget");
const holder = globalThis as typeof globalThis & { [key]?: AsyncLocalStorage<Budget> };
const store: AsyncLocalStorage<Budget> = holder[key] ?? new AsyncLocalStorage<Budget>();
holder[key] = store;

/** Calls kept back for the work that ends a run (saving progress, answering Meta). */
const reserve = 3;

/** Reads a SUBREQUEST_LIMIT value: a whole number from 10 up, or 50 (Workers Free). */
export function callLimitFrom(value: unknown) {
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 10 ? limit : 50;
}

/** Runs one Worker invocation with its own call count. */
export function withCallBudget<T>(limit: number, run: () => T): T {
  return store.run({ calls: 0, limit }, run);
}

/** Counts one outside call made in the current run. */
export function countCall() {
  const budget = store.getStore();
  if (budget) budget.calls += 1;
}

/** How many more calls this run can make, keeping a few back; Infinity outside a counted run (tests, local dev). */
export function callsLeft() {
  const budget = store.getStore();
  return budget ? budget.limit - reserve - budget.calls : Number.POSITIVE_INFINITY;
}

/** Thrown when a webhook delivery runs out of calls: Meta gets an error and sends the delivery again later. */
export class CallBudgetSpent extends Error {
  constructor() {
    super("This run reached Cloudflare's limit on outside calls.");
    this.name = "CallBudgetSpent";
  }
}
