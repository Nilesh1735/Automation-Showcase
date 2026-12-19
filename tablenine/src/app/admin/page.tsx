import { redirect } from "next/navigation";
import { canManage, requireStaff } from "@/lib/staff";

/** Owners and managers start on the dashboard; front desk and kitchen staff on the orders board. */
export default async function AdminHome() {
  const staff = await requireStaff();
  redirect(canManage(staff.role) ? "/admin/dashboard" : "/admin/orders");
}
