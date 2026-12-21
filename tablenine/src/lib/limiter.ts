import { hmacSha256Hex } from "@/lib/crypto";

/**
 * The per-visitor limiter's core, shared by server actions (src/lib/ratelimit.ts) and the proxy, which can't use
 * next/headers. Hits are counted exactly in the database by visitor_take (supabase/migrations).
 */

export type Window = { perMinute: number; perTenMinutes?: number; perHour: number; perDay?: number };
export type HitKind = "code" | "order" | "sign_in" | "verify" | "payment" | "refresh";
/** person: this browser; network: an IPv4 address, an IPv6 /64 or its /48; place: one QR code from one network; number: one phone number from one network; busy: the limiter couldn't answer. */
export type LimitScope = "person" | "network" | "place" | "number" | "busy";
export type Check = { scope: Exclude<LimitScope, "busy">; visitor: string; limit: Window };

export type VisitorPass =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; scope: LimitScope; retryAfterSeconds: number };

type Limits = { person?: Window; network: Window; wide: Window };

/**
 * A diner is counted by browser, with a much higher limit for the whole network as a backstop (a restaurant's guest
 * Wi-Fi puts every guest behind one address), and three times that for an IPv6 /48, so one tunnel or server range
 * can't pose as hundreds of networks. Staff sign-in and session refreshes are counted by network only.
 */
export const visitorLimits: Record<HitKind, Limits> = {
  code: {
    person: { perMinute: 3, perHour: 10 },
    network: { perMinute: 15, perHour: 100 },
    wide: { perMinute: 45, perHour: 300 }
  },
  order: {
    person: { perMinute: 5, perHour: 20 },
    network: { perMinute: 20, perHour: 150 },
    wide: { perMinute: 60, perHour: 450 }
  },
  sign_in: { network: { perMinute: 5, perHour: 20 }, wide: { perMinute: 15, perHour: 60 } },
  verify: {
    person: { perMinute: 10, perHour: 30 },
    network: { perMinute: 30, perHour: 200 },
    wide: { perMinute: 90, perHour: 600 }
  },
  payment: {
    person: { perMinute: 10, perHour: 60 },
    network: { perMinute: 60, perHour: 600 },
    wide: { perMinute: 180, perHour: 1800 }
  },
  refresh: { network: { perMinute: 10, perHour: 60 }, wide: { perMinute: 30, perHour: 180 } }
};

/** Codes sent by WhatsApp are paid messages, so they also have daily limits. */
export const paidCodeLimits: Limits = {
  person: { perMinute: 3, perHour: 6, perDay: 10 },
  network: { perMinute: 10, perHour: 40, perDay: 60 },
  wide: { perMinute: 30, perHour: 120, perDay: 180 }
};

/**
 * One QR code from one network. Kept well under the per-code limits in diner.ts, so one device (its IPv4 address and
 * its IPv6 /64) can't use up a table or the counter for everyone else.
 */
export const placeLimits: Record<"code" | "order", { table: Window; pickup: Window }> = {
  code: {
    table: { perMinute: 3, perTenMinutes: 5, perHour: 15 },
    pickup: { perMinute: 10, perTenMinutes: 35, perHour: 150 }
  },
  order: {
    table: { perMinute: 5, perTenMinutes: 6, perHour: 20 },
    pickup: { perMinute: 8, perTenMinutes: 30, perHour: 150 }
  }
};

/**
 * Wrong codes for one number from one network. A stranger who knows a guest's number uses up only their own tries,
 * not the guest's; the code itself allows 15 tries in total (otp_attempt).
 */
export const numberTries: Window = { perMinute: 5, perTenMinutes: 5, perHour: 10 };

/**
 * What happens when the limiter can't answer. Codes cost money, and sign-in and session refreshes use Supabase Auth's
 * limits, which every staff member shares (Auth sees the Worker's address): those are refused. Orders and payment
 * steps fall back to a rough count in this Worker instance, so a database hiccup doesn't stop a restaurant taking
 * orders but a flood is still slowed.
 */
export const failClosed: Record<HitKind, boolean> = {
  code: true,
  sign_in: true,
  verify: true,
  refresh: true,
  order: false,
  payment: false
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

/**
 * The network an address belongs to: an IPv4 address as it is, an IPv6 address by its /64, which a home or mobile
 * line gets whole. IPv4 written as IPv6 (::ffff:a.b.c.d) counts as the IPv4 address.
 */
export function visitorNetwork(ip: string) {
  const parsed = parseAddress(ip);
  if (!parsed) return ip.trim().toLowerCase();
  return "v4" in parsed ? parsed.v4 : `${prefix(parsed.v6, 4)}::/64`;
}

/** The IPv6 /48 an address belongs to, or null for IPv4 (whose network key is already one address). */
export function visitorWideNetwork(ip: string) {
  const parsed = parseAddress(ip);
  return parsed && "v6" in parsed ? `${prefix(parsed.v6, 3)}::/48` : null;
}

/** The network checks for one address: its network, and for IPv6 also its /48. */
export async function networkChecks(secret: string, kind: HitKind, ip: string, limits = visitorLimits[kind]) {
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

const scopes = new Set(["person", "network", "place", "number"]);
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
        if (error) console.error(`TableNine: a per-visitor hit couldn't be given back: ${error.message}`);
      }
    };
  }
  if (value.ok === false && typeof value.scope === "string" && scopes.has(value.scope)) {
    const seconds = typeof value.retry_after === "number" && value.retry_after > 0 ? value.retry_after : 60;
    return { ok: false, scope: value.scope as LimitScope, retryAfterSeconds: Math.ceil(seconds) };
  }
  return null;
}

const fallbackHits = new Map<string, number[]>();
const fallbackKeys = 2000;

/** A rough per-minute count in this Worker instance, used only while the database can't answer. */
export function fallbackTake(kind: HitKind, checks: Check[], now = Date.now()): VisitorPass {
  for (const check of checks) {
    const key = `${kind}|${check.visitor}`;
    const recent = (fallbackHits.get(key) ?? []).filter((at) => at > now - 60_000);
    if (recent.length >= check.limit.perMinute) return { ok: false, scope: check.scope, retryAfterSeconds: 60 };
  }
  for (const check of checks) {
    const key = `${kind}|${check.visitor}`;
    const recent = (fallbackHits.get(key) ?? []).filter((at) => at > now - 60_000);
    fallbackHits.delete(key);
    fallbackHits.set(key, [...recent, now]);
  }
  while (fallbackHits.size > fallbackKeys) {
    const oldest = fallbackHits.keys().next().value;
    if (oldest === undefined) break;
    fallbackHits.delete(oldest);
  }
  return { ok: true, release: async () => {} };
}

export function resetFallback() {
  fallbackHits.clear();
}

const allowed: VisitorPass = { ok: true, release: async () => {} };

/**
 * Takes one hit of `kind` if every check is within its limits. A refused request records nothing, so a lockout ends
 * on its own. When the database doesn't answer within 3 seconds, `failClosed` decides.
 */
export async function takeHits(client: RpcClient, kind: HitKind, checks: Check[]): Promise<VisitorPass> {
  if (checks.length === 0) return allowed;
  const args = {
    hit_kind: kind,
    checks: checks.map(({ scope, visitor, limit }) => ({
      scope,
      visitor,
      per_minute: limit.perMinute,
      per_hour: limit.perHour,
      ...(limit.perTenMinutes ? { per_ten_minutes: limit.perTenMinutes } : {}),
      ...(limit.perDay ? { per_day: limit.perDay } : {})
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
  if (pass) return pass;
  console.error(
    `TableNine: the per-visitor limit for ${kind} couldn't be checked (${problem}); ${failClosed[kind] ? "refused" : "counted in this instance only"}.`
  );
  return failClosed[kind] ? { ok: false, scope: "busy", retryAfterSeconds: 60 } : fallbackTake(kind, checks);
}
