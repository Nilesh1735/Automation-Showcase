/** Staff roles, safe to use in the browser as well as on the server. The database's staff_role enum matches. */
export const staffRoles = ["owner", "manager", "cashier", "kitchen"] as const;
export type StaffRole = (typeof staffRoles)[number];

export const roleNames: Record<StaffRole, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Front desk / cashier",
  kitchen: "Kitchen"
};

/** Owners and managers: menu, tables, settings, stock, discounts and reports. */
export const canManage = (role: StaffRole) => role === "owner" || role === "manager";
/** Owners, managers and front desk / cashier: take orders, settle bills, check hotel guests in and out. */
export const canFrontDesk = (role: StaffRole) => canManage(role) || role === "cashier";
