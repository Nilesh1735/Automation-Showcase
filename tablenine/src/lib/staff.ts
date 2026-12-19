import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { canFrontDesk, canManage, type StaffRole } from "@/lib/roles";
import { readStaffSession, signingKeysFor } from "@/lib/staff-session";
import { staffClient } from "@/lib/supabase/server";

export { canFrontDesk, canManage, type StaffRole };
export type StaffMember = { userId: string; name: string; role: StaffRole; email: string };

/**
 * The session's claims, checked locally against the project's signing keys, or null. Never calls Supabase Auth: a
 * session that needs refreshing counts as signed out here, because only the proxy refreshes (within its limit), and
 * server actions can be called on any path, where the proxy doesn't run its staff checks.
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
 * The signed-in staff member, checked against the staff table. Anyone else goes to the sign-in page.
 * Every staff page and action starts here; the database's policies check again on each query.
 */
export const requireStaff = cache(async (): Promise<StaffMember> => {
  const supabase = await staffClient();
  const claims = await verifiedStaffClaims(supabase);
  const userId = claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: staff } = await supabase
    .from("staff")
    .select("user_id, name, role")
    .eq("user_id", userId)
    .maybeSingle();
  if (!staff) redirect("/admin/login?reason=not-staff");
  return { userId, name: staff.name, role: staff.role as StaffRole, email: String(claims?.email ?? "") };
});

/** Owners and managers. Anyone else goes back to the orders board. */
export async function requireManager() {
  const staff = await requireStaff();
  if (!canManage(staff.role)) redirect("/admin/orders");
  return staff;
}

/** Owners, managers and front desk staff. */
export async function requireFrontDesk() {
  const staff = await requireStaff();
  if (!canFrontDesk(staff.role)) redirect("/admin/orders");
  return staff;
}

export async function requireOwner() {
  const staff = await requireStaff();
  if (staff.role !== "owner") redirect("/admin/orders");
  return staff;
}

/** For server actions: the staff member if their role is allowed, or null, without redirecting. */
export async function staffWithRole(allowed: (role: StaffRole) => boolean) {
  const staff = await requireStaff();
  return allowed(staff.role) ? staff : null;
}
