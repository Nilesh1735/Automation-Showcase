"use client";

import { IndianRupee, LayoutDashboard, type LucideIcon, Menu, Settings, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";

type Item = { href: string; label: string; icon: LucideIcon; count?: "waiting" };

export const navItems: Item[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/payments", label: "Payments", icon: IndianRupee, count: "waiting" },
  { href: "/settings", label: "Settings", icon: Settings }
];

const isCurrent = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The console's menu. "Payments" counts the payments clients say they've made, waiting to be checked. */
export function ConsoleNav({ waiting }: { waiting: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const current = navItems.find((item) => isCurrent(pathname, item.href));
  return (
    <nav className="anc-social-nav" aria-label="SyncNine Console">
      <button
        type="button"
        className="anc-button anc-button-small anc-button-ghost anc-social-menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
        <span>
          Menu<span className="anc-social-menu-current">{current ? `: ${current.label}` : ""}</span>
        </span>
      </button>
      <div id={menuId} className={`anc-social-groups${open ? " is-open" : ""}`}>
        <div className="anc-social-group">
          <p id={`${menuId}-console`}>Subscriptions</p>
          <ul aria-labelledby={`${menuId}-console`}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const count = item.count === "waiting" ? waiting : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span>{item.label}</span>
                    {count > 0 && (
                      <span className="anc-social-count">
                        {count}
                        <span className="visually-hidden"> to check</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </nav>
  );
}
