import "server-only";
import { cookies, headers } from "next/headers";
import { hmacSha256Hex } from "@/lib/crypto";
import { supabaseSecretKey } from "@/lib/env";
import {
  type Check,
  type HitKind,
  networkChecks,
  numberTries,
  paidCodeLimits,
  placeLimits,
  takeHits,
  type VisitorPass,
  visitorIp,
  visitorLimits
} from "@/lib/limiter";
import { serviceClient } from "@/lib/supabase/server";

export {
  type LimitScope,
  numberTries,
  paidCodeLimits,
  placeLimits,
  type VisitorPass,
  visitorIp,
  visitorLimits,
  visitorNetwork,
  visitorWideNetwork
} from "@/lib/limiter";

export type VisitorKind = HitKind;

const browserCookie = "tn_browser";
const browserIdPattern = /^[0-9a-f]{32}$/;

/** This browser's random id for counting, set on its first limited request. It holds nothing about the guest. */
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

/** This request's IP, as Cloudflare reports it. */
export async function requestIp() {
  const list = await headers();
  return visitorIp((name) => list.get(name));
}

export type HitOptions = {
  /** Also count this QR code from this network (codes and orders). */
  place?: { code: string; pickup: boolean };
  /** Also count tries at this phone number's code from this network (verify). */
  number?: string;
  /** Codes sent by WhatsApp: the stricter limits with daily caps. */
  paid?: boolean;
};

/**
 * Takes one hit of `kind` for this visitor if their browser, their network and the optional place or number keys are
 * all within limits. Without an IP (which shouldn't happen behind Cloudflare) only the browser is counted, and the
 * request is logged. If the database can't answer, `failClosed` in limiter.ts decides.
 */
export async function takeVisitorHit(kind: VisitorKind, options: HitOptions = {}): Promise<VisitorPass> {
  const limits = kind === "code" && options.paid ? paidCodeLimits : visitorLimits[kind];
  const secret = supabaseSecretKey();
  const checks: Check[] = [];
  if (limits.person) {
    checks.push({
      scope: "person",
      visitor: await hmacSha256Hex(secret, `browser|${await browserId()}`),
      limit: limits.person
    });
  }
  const ip = await requestIp();
  if (ip) {
    const network = await networkChecks(secret, kind, ip, limits);
    checks.push(...network);
    const networkKey = network[0]?.visitor ?? "";
    if (options.place && (kind === "code" || kind === "order")) {
      checks.push({
        scope: "place",
        visitor: await hmacSha256Hex(secret, `place|${kind}|${options.place.code}|${networkKey}`),
        limit: placeLimits[kind][options.place.pickup ? "pickup" : "table"]
      });
    }
    if (options.number && kind === "verify") {
      checks.push({
        scope: "number",
        visitor: await hmacSha256Hex(secret, `number|${options.number}|${networkKey}`),
        limit: numberTries
      });
    }
  } else {
    console.error(`TableNine: no visitor IP on a ${kind} request, so the network limit was skipped.`);
  }
  return takeHits(serviceClient(), kind, checks);
}
