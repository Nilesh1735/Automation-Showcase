import "server-only";
import { cookies, headers } from "next/headers";
import { hmacSha256Hex } from "@/lib/crypto";
import { supabaseSecretKey } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

type Limit = { perMinute: number; perHour: number };

/**
 * Per-visitor limits, counted exactly in the database (visitor_take in supabase/migrations). A diner is counted by
 * browser, with a much higher limit for the whole network as a backstop: a restaurant's or cafe's guest Wi-Fi puts
 * every guest behind one address. Staff sign-in is counted by network only.
 */
export const visitorLimits: Record<"code" | "order" | "sign_in", { person?: Limit; network: Limit }> = {
  code: { person: { perMinute: 3, perHour: 10 }, network: { perMinute: 15, perHour: 100 } },
  order: { person: { perMinute: 4, perHour: 20 }, network: { perMinute: 20, perHour: 150 } },
  sign_in: { network: { perMinute: 5, perHour: 20 } }
};

export type VisitorKind = keyof typeof visitorLimits;
export type LimitScope = "person" | "network";

/** Allowed, with a way to give the hit back if the request is then refused for another reason; or refused. */
export type VisitorPass =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; scope: LimitScope; retryAfterSeconds: number };

const browserCookie = "tn_browser";
const browserIdPattern = /^[0-9a-f]{32}$/;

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

/**
 * The network an address belongs to: an IPv4 address as it is, an IPv6 address by its /64, which a home or mobile
 * line gets whole. IPv4 written as IPv6 (::ffff:a.b.c.d) counts as the IPv4 address.
 */
export function visitorNetwork(ip: string) {
  const address =
    ip
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  if (!address.includes(":")) return address;
  const hextets = ipv6Hextets(address);
  if (!hextets) return address;
  if (hextets.slice(0, 5).every((value) => value === 0) && hextets[5] === 0xffff) {
    const [high = 0, low = 0] = hextets.slice(6);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
  }
  return `${hextets
    .slice(0, 4)
    .map((value) => value.toString(16))
    .join(":")}::/64`;
}

/** This browser's random id for counting, set on its first code or order request. It holds nothing about the guest. */
async function browserId() {
  const store = await cookies();
  const existing = store.get(browserCookie)?.value;
  if (existing && browserIdPattern.test(existing)) return existing;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const id = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  store.set(browserCookie, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30
  });
  return id;
}

const allowed: VisitorPass = { ok: true, release: async () => {} };

function readTake(data: unknown): VisitorPass | null {
  if (!data || typeof data !== "object") return null;
  const value = data as { ok?: unknown; ids?: unknown; scope?: unknown; retry_after?: unknown };
  if (value.ok === true && Array.isArray(value.ids) && value.ids.every((id) => typeof id === "number")) {
    const ids = value.ids as number[];
    return {
      ok: true,
      release: async () => {
        const { error } = await serviceClient().rpc("visitor_release", { hit_ids: ids });
        if (error) console.error(`TableNine: a per-visitor hit couldn't be given back: ${error.message}`);
      }
    };
  }
  if (value.ok === false && (value.scope === "person" || value.scope === "network")) {
    const seconds = typeof value.retry_after === "number" && value.retry_after > 0 ? value.retry_after : 60;
    return { ok: false, scope: value.scope, retryAfterSeconds: Math.ceil(seconds) };
  }
  return null;
}

/**
 * Takes one hit of `kind` for this visitor if both their browser and their network are within limits. A refused
 * request records nothing, so a lockout ends on its own. Without an IP (which shouldn't happen behind Cloudflare)
 * only the browser is counted, and the request is logged; if the database can't be reached the request is allowed
 * and logged, so a fault never locks everyone out. The per-number, per-table and site-wide limits still apply.
 */
export async function takeVisitorHit(kind: VisitorKind): Promise<VisitorPass> {
  const limits = visitorLimits[kind];
  const secret = supabaseSecretKey();
  const checks: { scope: LimitScope; visitor: string; per_minute: number; per_hour: number }[] = [];
  if (limits.person) {
    checks.push({
      scope: "person",
      visitor: await hmacSha256Hex(secret, `browser|${await browserId()}`),
      per_minute: limits.person.perMinute,
      per_hour: limits.person.perHour
    });
  }
  const headersList = await headers();
  const ip = visitorIp((name) => headersList.get(name));
  if (ip) {
    checks.push({
      scope: "network",
      visitor: await hmacSha256Hex(secret, `network|${visitorNetwork(ip)}`),
      per_minute: limits.network.perMinute,
      per_hour: limits.network.perHour
    });
  } else {
    console.error(`TableNine: no visitor IP on a ${kind} request, so the network limit was skipped.`);
  }
  if (checks.length === 0) return allowed;

  const { data, error } = await serviceClient().rpc("visitor_take", { hit_kind: kind, checks });
  const pass = error ? null : readTake(data);
  if (!pass) {
    console.error(`TableNine: the per-visitor limit for ${kind} couldn't be checked: ${error?.message ?? "no data"}`);
    return allowed;
  }
  return pass;
}
