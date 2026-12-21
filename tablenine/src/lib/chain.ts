import "server-only";
import { indiaDate, indiaDayRange } from "@/lib/billing";
import {
  type ChainOutlet,
  type ChainPeriod,
  chainSecretFrom,
  type OutletResult,
  type OutletSummary,
  outletSummarySchema,
  parseChainOutlets,
  rawSummarySchema,
  sampleOutlets
} from "@/lib/chain-report";
import { safeEqual } from "@/lib/crypto";
import { lastIndiaDays } from "@/lib/dashboard";
import { isDemo } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

/**
 * The owner's chain view across outlets. Each outlet is its own copy of TableNine with its own database. Every outlet
 * in a chain has the same CHAIN_SECRET and answers /api/chain/summary with its own sums. The outlet the owner signs in
 * to also lists the others in CHAIN_OUTLETS, reads them all and shows them together on /admin/chain.
 */

export function chainSecret() {
  return chainSecretFrom(process.env.CHAIN_SECRET);
}

export function chainOutlets(): ChainOutlet[] {
  return parseChainOutlets(process.env.CHAIN_OUTLETS);
}

/**
 * Whether the chain view shows sample outlets beside this one: only on the showcase, and only while no other outlets
 * are listed in CHAIN_OUTLETS, so a real chain always wins. CHAIN_SECRET alone doesn't turn the samples off.
 */
export function chainSamplesOn() {
  return isDemo() && chainOutlets().length === 0;
}

/** Whether this copy shows the chain view: a secret and at least one other outlet to read, or the showcase samples. */
export function chainViewOn() {
  return chainSamplesOn() || (chainSecret() !== null && chainOutlets().length > 0);
}

/** Whether a request carries this chain's secret as "Authorization: Bearer <secret>". */
export function chainRequestAllowed(request: Request) {
  const secret = chainSecret();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return token.length > 0 && safeEqual(token, secret);
}

/** This outlet's sums for the last `days` India days, today included. */
export async function localSummary(days: ChainPeriod, now = new Date()): Promise<OutletSummary> {
  const today = indiaDate(now);
  const first = lastIndiaDays(today, days)[0] ?? today;
  const start = indiaDayRange(first);
  const end = indiaDayRange(today);
  if (!start || !end) throw new Error("Couldn't work out the dates.");
  const { data, error } = await serviceClient().rpc("chain_summary", { p_from: start.from, p_to: end.to });
  if (error) throw new Error(`Couldn't load this outlet's numbers: ${error.message}`);
  const raw = rawSummarySchema.parse(data);
  const outlet = (process.env.OUTLET_NAME ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || raw.name.slice(0, 60);
  return { ...raw, outlet: outlet || "This outlet", days, from: first, to: today };
}

/** Another outlet's sums, read from its /api/chain/summary. Never throws: a failure names the outlet and why. */
export async function remoteSummary(outlet: ChainOutlet, days: ChainPeriod, secret: string): Promise<OutletResult> {
  const failed = (error: string): OutletResult => ({ ok: false, url: outlet.url, name: outlet.name, error });
  try {
    const response = await fetch(`${outlet.url}/api/chain/summary?days=${days}`, {
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000)
    });
    if (response.status === 401 || response.status === 404)
      return failed("It didn't accept the chain secret. Check CHAIN_SECRET is the same on both outlets.");
    if (!response.ok) return failed(`It answered with an error (${response.status}).`);
    const parsed = outletSummarySchema.safeParse(await response.json());
    if (!parsed.success) return failed("Its answer wasn't readable. Update it to the latest TableNine.");
    return { ok: true, url: outlet.url, summary: { ...parsed.data, outlet: outlet.name } };
  } catch (error) {
    return failed(
      error instanceof Error && error.name === "TimeoutError"
        ? "It took too long to answer."
        : "It couldn't be reached."
    );
  }
}

function ownResult(days: ChainPeriod) {
  return localSummary(days).then(
    (summary): OutletResult => ({ ok: true, url: null, summary }),
    (): OutletResult => ({ ok: false, url: "", name: "This outlet", error: "Its own numbers didn't load." })
  );
}

/** This outlet and every listed one, this outlet first. On the showcase, this outlet and its sample outlets. */
export async function chainResults(days: ChainPeriod): Promise<OutletResult[]> {
  if (chainSamplesOn()) {
    const own = await ownResult(days);
    if (!own.ok) return [own];
    return [
      own,
      ...sampleOutlets(own.summary).map((summary): OutletResult => ({ ok: true, url: null, summary, sample: true }))
    ];
  }
  const secret = chainSecret();
  if (!secret) return [];
  const [own, ...others] = await Promise.all([
    ownResult(days),
    ...chainOutlets().map((outlet) => remoteSummary(outlet, days, secret))
  ]);
  return [own as OutletResult, ...others];
}
