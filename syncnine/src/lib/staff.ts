import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabasePublishableKey, supabaseSecretKey, supabaseUrl } from "@/lib/env";
import { networkChecks, takeHits, type VisitorPass, visitorIp } from "@/lib/limiter";
import { readStaffSession, signingKeysFor } from "@/lib/staff-session";
import { serviceClient, staffClient } from "@/lib/supabase/server";

export type StaffRole = "owner" | "admin" | "agent";
export type StaffMember = { userId: string; name: string; role: StaffRole; email: string };

/**
 * The session's claims, checked locally against the project's signing keys, or null. Never calls Supabase Auth: only
 * the proxy refreshes sessions (within its limit).
 */
export async function verifiedStaffClaims(supabase: Awaited<ReturnType<typeof staffClient>>) {
  const session = readStaffSession((await cookies()).getAll(), supabaseUrl());
  if (session.state !== "fresh") return null;
  const jwks = await signingKeysFor(session.kid, supabaseUrl(), supabasePublishableKey());
  if (!jwks) return null;
  try {
    const { data } = await supabase.auth.getClaims(undefined, { jwks });
    return data?.claims ?? null;
  } catch {
    return null;
  }
}

/**
 * The signed-in staff member, checked against the staff table. Anyone else goes to the sign-in page. Every page and
 * action starts here; the database's policies check again on each query made as the staff member.
 */
export const requireStaff = cache(async (): Promise<StaffMember> => {
  const supabase = await staffClient();
  const claims = await verifiedStaffClaims(supabase);
  const userId = claims?.sub;
  if (!userId) redirect("/login");
  const { data: staff, error } = await supabase
    .from("staff")
    .select("user_id, name, role")
    .eq("user_id", userId)
    .maybeSingle();
  // A database that doesn't answer isn't "not on the team": the error page offers another try.
  if (error) throw new Error(`The staff table couldn't be read (${error.message}).`);
  if (!staff) redirect("/login?reason=not-staff");
  return { userId, name: staff.name, role: staff.role as StaffRole, email: String(claims?.email ?? "") };
});

/** Owners and admins: connections, settings, templates, flows, campaigns, rules and posts. */
export async function requireAdmin() {
  const staff = await requireStaff();
  if (staff.role === "agent") redirect("/whatsapp/chat?reason=admins-only");
  return staff;
}

export async function requireOwner() {
  const staff = await requireStaff();
  if (staff.role !== "owner") redirect("/whatsapp/chat?reason=owner-only");
  return staff;
}

export const isAdminRole = (role: StaffRole) => role === "owner" || role === "admin";

/** For server actions: the staff member if their role is allowed, otherwise null (the action answers with an error). */
export async function staffWithRole(minimum: StaffRole): Promise<StaffMember | null> {
  const staff = await requireStaff();
  if (minimum === "owner" && staff.role !== "owner") return null;
  if (minimum === "admin" && !isAdminRole(staff.role)) return null;
  return staff;
}

/** This request's IP, as Cloudflare reports it. */
export async function requestIp() {
  const list = await headers();
  return visitorIp((name) => list.get(name));
}

/** One sign-in try for this network, counted in the database. */
export async function takeSignInHit(): Promise<VisitorPass> {
  const ip = await requestIp();
  if (!ip) return { ok: false, scope: "busy", retryAfterSeconds: 60 };
  const secret = supabaseSecretKey();
  return takeHits(serviceClient(), "sign_in", await networkChecks(secret, "sign_in", ip));
}
