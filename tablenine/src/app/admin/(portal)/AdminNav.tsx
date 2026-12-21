"use client";

import {
  BedDouble,
  Boxes,
  ChefHat,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Printer,
  QrCode,
  ReceiptText,
  Settings,
  Star,
  Store,
  UserRound,
  Users,
  UtensilsCrossed
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { StaffRole } from "@/lib/staff";
import { signOutAction } from "../actions";

const links = [
  {
    href: "/admin/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: ["owner", "manager"]
  },
  {
    href: "/admin/chain",
    label: "Outlets",
    icon: Store,
    roles: ["owner"],
    chainOnly: true
  },
  {
    href: "/admin/orders",
    label: "Orders",
    icon: ChefHat,
    roles: ["owner", "manager", "cashier", "kitchen"]
  },
  {
    href: "/admin/printer",
    label: "Printer",
    icon: Printer,
    roles: ["owner", "manager", "cashier", "kitchen"]
  },
  {
    href: "/admin/billing",
    label: "Billing",
    icon: ReceiptText,
    roles: ["owner", "manager", "cashier"]
  },
  {
    href: "/admin/rooms",
    label: "Rooms",
    icon: BedDouble,
    roles: ["owner", "manager", "cashier"]
  },
  {
    href: "/admin/menu",
    label: "Menu",
    icon: UtensilsCrossed,
    roles: ["owner", "manager", "cashier", "kitchen"]
  },
  {
    href: "/admin/inventory",
    label: "Stock",
    icon: Boxes,
    roles: ["owner", "manager"]
  },
  {
    href: "/admin/tables",
    label: "Tables",
    icon: QrCode,
    roles: ["owner", "manager"]
  },
  {
    href: "/admin/guests",
    label: "Guests",
    icon: Megaphone,
    roles: ["owner", "manager"]
  },
  {
    href: "/admin/feedback",
    label: "Feedback",
    icon: Star,
    roles: ["owner", "manager"]
  },
  { href: "/admin/team", label: "Team", icon: Users, roles: ["owner"] },
  {
    href: "/admin/settings",
    label: "Settings",
    icon: Settings,
    roles: ["owner", "manager"]
  },
  {
    href: "/admin/account",
    label: "Account",
    icon: UserRound,
    roles: ["owner", "manager", "cashier", "kitchen"]
  }
] as const;

/** `chain`: the owner's chain view is set up on this outlet (src/lib/chain.ts). */
export function AdminNav({ name, role, chain = false }: { name: string; role: StaffRole; chain?: boolean }) {
  const path = usePathname();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <nav aria-label="Staff portal" className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1">
        {links
          .filter((link) => (link.roles as readonly StaffRole[]).includes(role) && (chain || !("chainOnly" in link)))
          .map(({ href, label, icon: Icon }) => {
            const current = path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors ${
                  current ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink"
                }`}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            );
          })}
      </nav>
      <span className="hidden text-sm text-muted lg:inline">{name}</span>
      <form action={signOutAction}>
        <button type="submit" className="btn btn-ghost btn-small" aria-label="Sign out">
          <LogOut className="size-4" aria-hidden />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </form>
    </div>
  );
}
