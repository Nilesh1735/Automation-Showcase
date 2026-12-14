import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { staffClient } from "@/lib/supabase/server";

export type StaffRole = "owner" | "manager" | "kitchen";
export type StaffMember = { userId: string; name: string; role: StaffRole; email: string };

/**
 * The signed-in staff member, checked against the staff table. Anyone else goes to the sign-in page.
 * Every staff page and action starts here; the database's policies check again on each query.
 */
export const requireStaff = cache(async (): Promise<StaffMember> => {
  const supabase = await staffClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: staff } = await supabase
    .from("staff")
    .select("user_id, name, role")
    .eq("user_id", userId)
    .maybeSingle();
  if (!staff) redirect("/admin/login?reason=not-staff");
  return { userId, name: staff.name, role: staff.role as StaffRole, email: String(data?.claims?.email ?? "") };
});

export async function requireManager() {
  const staff = await requireStaff();
  if (staff.role === "kitchen") redirect("/admin/orders");
  return staff;
}

export async function requireOwner() {
  const staff = await requireStaff();
  if (staff.role !== "owner") redirect("/admin/orders");
  return staff;
}

export const canManage = (role: StaffRole) => role === "owner" || role === "manager";
