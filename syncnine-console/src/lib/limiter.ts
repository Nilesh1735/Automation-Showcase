import { hmacSha256Hex } from "@/lib/crypto";
import { logProblem } from "@/lib/problem";

/**
 * Per-network limits for staff sign-in and session refreshes, counted exactly in the database by visitor_take
 * (supabase/migrations). Both use Supabase Auth, which sees every call from the Worker's one address, so its limits
 * are shared by all staff; these keep one network from using them up. Taken from TableNine (src/lib/limiter.ts).
 */

export type Window = { perMinute: number; perHour: number };
export type HitKind = "sign_in" | "refresh" | "pay";
/** network: an IPv4 address or an IPv6 /64 (and its /48); busy: the limiter couldn't answer. */
export type LimitScope = "network" | "busy";
export type Check = { scope: "network"; visitor: string; limit: Window };

export type VisitorPass =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; scope: LimitScope; retryAfterSeconds: number };

export const visitorLimits: Record<HitKind, { network: Window; wide: Window }> = {
  sign_in: { network: { perMinute: 5, perHour: 20 }, wide: { perMinute: 15, perHour: 60 } },
  // Only sessions this project signed can be renewed (proxy.ts checks the signature first), so this can be roomy.
  refresh: { network: { perMinute: 30, perHour: 300 }, wide: { perMinute: 90, perHour: 900 } },
  // "I've paid" on a client's pay page.
  pay: { network: { perMinute: 5, perHour: 20 }, wide: { perMinute: 15, perHour: 60 } }
};

/** The visitor's IP: Cloudflare's own header first, then the usual proxy headers. */
export function visitorIp(get: (name: string) => string | null) {
  const forwarded = get("x-forwarded-for")?.split(",")[0]?.trim();
  return get("cf-connecting-ip")?.trim() || get("x-real-ip")?.trim() || forwarded || null;
}

function ipv4Parts(text: string) {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return null;
  return parts.map(Number);
}

function ipv6Hextets(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groups = (half: string | undefined) => {
    if (!half) return [];
    const out: number[] = [];
    const pieces = half.split(":");
    for (const [index, piece] of pieces.entries()) {
      if (piece.includes(".") && index === pieces.length - 1) {
        const v4 = ipv4Parts(piece);
        if (!v4) return null;
        out.push(((v4[0] ?? 0) << 8) | (v4[1] ?? 0), ((v4[2] ?? 0) << 8) | (v4[3] ?? 0));
      } else if (/^[0-9a-f]{1,4}$/.test(piece)) {
        out.push(Number.parseInt(piece, 16));
      } else {
        return null;
      }
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = groups(halves[1]);
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  return missing >= 1 ? [...head, ...new Array<number>(missing).fill(0), ...tail] : null;
}

function parseAddress(ip: string): { v4: string } | { v6: number[] } | null {
  const address =
    ip
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  if (!address.includes(":")) return ipv4Parts(address) ? { v4: address } : null;
  const hextets = ipv6Hextets(address);
  if (!hextets) return null;
  if (hextets.slice(0, 5).every((value) => value === 0) && hextets[5] === 0xffff) {
    const [high = 0, low = 0] = hextets.slice(6);
    return { v4: [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".") };
  }
  return { v6: hextets };
}

const prefix = (hextets: number[], groups: number) =>
  hextets
    .slice(0, groups)
    .map((value) => value.toString(16))
    .join(":");

/** An IPv4 address as it is, an IPv6 address by its /64. IPv4 written as IPv6 counts as the IPv4 address. */
export function visitorNetwork(ip: string) {
  const parsed = parseAddress(ip);
  if (!parsed) return ip.trim().toLowerCase();
  return "v4" in parsed ? parsed.v4 : `${prefix(parsed.v6, 4)}::/64`;
}

/** The IPv6 /48 an address belongs to, or null for IPv4. */
export function visitorWideNetwork(ip: string) {
  const parsed = parseAddress(ip);
  return parsed && "v6" in parsed ? `${prefix(parsed.v6, 3)}::/48` : null;
}

export async function networkChecks(secret: string, kind: HitKind, ip: string) {
  const limits = visitorLimits[kind];
  const checks: Check[] = [
    { scope: "network", visitor: await hmacSha256Hex(secret, `network|${visitorNetwork(ip)}`), limit: limits.network }
  ];
  const wide = visitorWideNetwork(ip);
  if (wide) checks.push({ scope: "network", visitor: await hmacSha256Hex(secret, `wide|${wide}`), limit: limits.wide });
  return checks;
}

export type RpcClient = {
  rpc: (
    name: string,
    args: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const rpcTimeoutMs = 3000;

function readTake(data: unknown, client: RpcClient): VisitorPass | null {
  if (!data || typeof data !== "object") return null;
  const value = data as { ok?: unknown; ids?: unknown; scope?: unknown; retry_after?: unknown };
  if (value.ok === true && Array.isArray(value.ids) && value.ids.every((id) => typeof id === "number")) {
    const ids = value.ids as number[];
    return {
      ok: true,
      release: async () => {
        const { error } = await client.rpc("visitor_release", { hit_ids: ids });
        if (error) logProblem("a sign-in hit couldn't be given back", { error: error.message });
      }
    };
  }
  if (value.ok === false && value.scope === "network") {
    const seconds = typeof value.retry_after === "number" && value.retry_after > 0 ? value.retry_after : 60;
    return { ok: false, scope: "network", retryAfterSeconds: Math.ceil(seconds) };
  }
  return null;
}

/**
 * Takes one hit of `kind` if every check is within its limits. A refused request records nothing, so a lockout ends
 * on its own. Both kinds use Supabase Auth's shared limits, so when the database doesn't answer within 3 seconds the
 * request is refused.
 */
/**
 * A first count in this instance's memory, per network and minute, in front of the database. A network sending more
 * tries in a minute than its limit is refused here, so a flood from one place can't turn into a database call per
 * request. The database still counts exactly across instances.
 */
const localHits = new Map<string, { minute: number; count: number }>();
const maxLocalEntries = 5000;

function takeLocalHit(kind: string, checks: Check[], now: number): VisitorPass | null {
  const minute = Math.floor(now / 60_000);
  const ids = checks.map((check) => ({ id: `${kind}|${check.visitor}`, perMinute: check.limit.perMinute }));
  for (const { id, perMinute } of ids) {
    const entry = localHits.get(id);
    if (entry?.minute === minute && entry.count >= perMinute) {
      return {
        ok: false,
        scope: "network",
        retryAfterSeconds: Math.max(1, Math.ceil(((minute + 1) * 60_000 - now) / 1000))
      };
    }
  }
  if (localHits.size >= maxLocalEntries) {
    for (const [id, entry] of localHits) if (entry.minute !== minute) localHits.delete(id);
    if (localHits.size >= maxLocalEntries) localHits.clear();
  }
  for (const { id } of ids) {
    const entry = localHits.get(id);
    localHits.set(id, entry?.minute === minute ? { minute, count: entry.count + 1 } : { minute, count: 1 });
  }
  return null;
}

/** A sign-in that worked doesn't count, or a team signing in together from one place would lock itself out. */
function giveBackLocalHit(kind: HitKind, checks: Check[], now: number) {
  const minute = Math.floor(now / 60_000);
  for (const check of checks) {
    const entry = localHits.get(`${kind}|${check.visitor}`);
    if (entry?.minute === minute && entry.count > 0) entry.count -= 1;
  }
}

/** A memory-only count for public lookups that don't need the exact database count: true while under the limit. */
export function memoryGate(kind: string, ip: string, perMinute: number, now = Date.now()) {
  const check: Check = { scope: "network", visitor: visitorNetwork(ip), limit: { perMinute, perHour: perMinute * 60 } };
  return takeLocalHit(kind, [check], now) === null;
}

export function resetLocalHits() {
  localHits.clear();
}

export async function takeHits(
  client: RpcClient,
  kind: HitKind,
  checks: Check[],
  now = Date.now()
): Promise<VisitorPass> {
  if (checks.length === 0) return { ok: false, scope: "busy", retryAfterSeconds: 60 };
  const refused = takeLocalHit(kind, checks, now);
  if (refused) return refused;
  const args = {
    hit_kind: kind,
    checks: checks.map(({ scope, visitor, limit }) => ({
      scope,
      visitor,
      per_minute: limit.perMinute,
      per_hour: limit.perHour
    }))
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ data: null; error: { message: string } }>((resolve) => {
    timer = setTimeout(() => resolve({ data: null, error: { message: "timed out" } }), rpcTimeoutMs);
  });
  let pass: VisitorPass | null = null;
  let problem = "no data";
  try {
    const { data, error } = await Promise.race([client.rpc("visitor_take", args), timeout]);
    if (error) problem = error.message;
    else pass = readTake(data, client);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  } finally {
    clearTimeout(timer);
  }
  if (pass?.ok) {
    const { release } = pass;
    return {
      ok: true,
      release: async () => {
        giveBackLocalHit(kind, checks, now);
        await release();
      }
    };
  }
  if (pass) return pass;
  logProblem("a limit couldn't be checked, so it was refused", { kind, error: problem });
  return { ok: false, scope: "busy", retryAfterSeconds: 60 };
}

/** What to tell someone who was refused. */
export function limitMessage(pass: Extract<VisitorPass, { ok: false }>) {
  if (pass.scope === "busy") return "Sign-in is busy. Please try again in a minute.";
  const minutes = Math.max(1, Math.ceil(pass.retryAfterSeconds / 60));
  return `Too many tries from this network. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
