import "server-only";
import { headers } from "next/headers";
import { hmacSha256Hex } from "@/lib/crypto";
import { supabaseSecretKey } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

/** Per-visitor limits, counted exactly in the database (visitor_hit in supabase/migrations). */
export const visitorLimits = {
  code: { perMinute: 3, perHour: 10 },
  order: { perMinute: 4, perHour: 20 },
  sign_in: { perMinute: 5, perHour: 20 }
} as const;

/** The visitor's IP: Cloudflare's own header first, then the usual proxy headers. */
export function visitorIp(get: (name: string) => string | null) {
  const forwarded = get("x-forwarded-for")?.split(",")[0]?.trim();
  return get("cf-connecting-ip")?.trim() || get("x-real-ip")?.trim() || forwarded || null;
}

/**
 * Whether this visitor may do one more of `kind` now. Without an IP (which shouldn't happen behind Cloudflare) the
 * request is allowed and logged, so a missing header never locks everyone out; the per-number, per-table and
 * site-wide limits still apply.
 */
export async function visitorMayContinue(kind: keyof typeof visitorLimits): Promise<boolean> {
  const headersList = await headers();
  const ip = visitorIp((name) => headersList.get(name));
  if (!ip) {
    console.error(`TableNine: no visitor IP on a ${kind} request, so the per-visitor limit was skipped.`);
    return true;
  }
  const visitor = await hmacSha256Hex(supabaseSecretKey(), `visitor|${ip}`);
  const { perMinute, perHour } = visitorLimits[kind];
  const { data, error } = await serviceClient().rpc("visitor_hit", {
    hit_kind: kind,
    hit_visitor: visitor,
    per_minute: perMinute,
    per_hour: perHour
  });
  if (error || typeof data !== "boolean") {
    console.error(`TableNine: the per-visitor limit for ${kind} couldn't be checked: ${error?.message ?? "no data"}`);
    return true;
  }
  return data;
}
