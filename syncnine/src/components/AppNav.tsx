"use client";

import {
  CalendarClock,
  CalendarDays,
  Handshake,
  Image,
  Layers,
  LayoutTemplate,
  type LucideIcon,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Send,
  Share2,
  SlidersHorizontal,
  UserPlus,
  Users,
  X,
  Zap
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";

type Item = {
  href: string;
  label: string;
  icon: LucideIcon;
  unread?: "whatsapp" | "instagram" | "facebook";
  admin?: boolean;
};

/** The menu: leads from every channel first, then WhatsApp, Instagram, Facebook and Cross-post, then the team. */
export const navGroups: { id: string; name: string; items: Item[] }[] = [
  {
    id: "leads",
    name: "Leads",
    items: [
      { href: "/leads", label: "Leads", icon: UserPlus },
      { href: "/leads/follow-ups", label: "Follow-ups", icon: CalendarClock },
      { href: "/leads/settings", label: "Lead settings", icon: SlidersHorizontal, admin: true }
    ]
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    items: [
      { href: "/whatsapp/chat", label: "Live chat", icon: MessageSquare, unread: "whatsapp" },
      { href: "/whatsapp/direct", label: "Direct message", icon: Send },
      { href: "/whatsapp/campaigns", label: "Bulk campaigns", icon: Megaphone, admin: true },
      { href: "/whatsapp/rules", label: "Automation rules", icon: Zap, admin: true },
      { href: "/whatsapp/templates", label: "Templates", icon: LayoutTemplate, admin: true },
      { href: "/whatsapp/flows", label: "WhatsApp flows", icon: Layers, admin: true },
      { href: "/whatsapp/setup", label: "API setup", icon: SlidersHorizontal, admin: true }
    ]
  },
  {
    id: "instagram",
    name: "Instagram",
    items: [
      { href: "/instagram/messages", label: "Direct messages", icon: Send, unread: "instagram" },
      { href: "/instagram/comments", label: "Comments", icon: MessageCircle },
      { href: "/instagram/content", label: "Content", icon: Image, admin: true },
      { href: "/instagram/collabs", label: "Brand collabs", icon: Handshake, admin: true },
      { href: "/instagram/rules", label: "Automation rules", icon: Zap, admin: true },
      { href: "/instagram/settings", label: "Connect and settings", icon: SlidersHorizontal, admin: true }
    ]
  },
  {
    id: "facebook",
    name: "Facebook",
    items: [
      { href: "/facebook/messages", label: "Messages", icon: MessageSquare, unread: "facebook" },
      { href: "/facebook/comments", label: "Comments", icon: MessageCircle },
      { href: "/facebook/rules", label: "Automation rules", icon: Zap, admin: true },
      { href: "/facebook/settings", label: "Connect and settings", icon: SlidersHorizontal, admin: true }
    ]
  },
  {
    id: "posting",
    name: "Cross-post",
    items: [
      { href: "/posts/cross-post", label: "Cross-post", icon: Share2, admin: true },
      { href: "/posts/calendar", label: "Content calendar", icon: CalendarDays, admin: true }
    ]
  },
  { id: "team", name: "Team", items: [{ href: "/team", label: "Team and password", icon: Users }] }
];

/** The menu item a page belongs to: the longest match, so /leads/follow-ups isn't also Leads. */
export function currentHref(pathname: string, hrefs: string[]) {
  return hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
}

export function AppNav({
  unread,
  isAdmin
}: {
  unread: Record<"whatsapp" | "instagram" | "facebook", number>;
  isAdmin: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const groups = navGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => isAdmin || !item.admin) }))
    .filter((group) => group.items.length > 0);
  const items = groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name })));
  const here = currentHref(
    pathname,
    items.map((item) => item.href)
  );
  const current = items.find((item) => item.href === here);
  return (
    <nav className="anc-social-nav" aria-label="SyncNine">
      <button
        type="button"
        className="anc-button anc-button-small anc-button-ghost anc-social-menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
        <span>
          Menu<span className="anc-social-menu-current">{current ? `: ${current.group}, ${current.label}` : ""}</span>
        </span>
      </button>
      <div id={menuId} className={`anc-social-groups${open ? " is-open" : ""}`}>
        {groups.map((group) => (
          <div key={group.id} className="anc-social-group">
            <p id={`${menuId}-${group.id}`}>{group.name}</p>
            <ul aria-labelledby={`${menuId}-${group.id}`}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const count = item.unread ? unread[item.unread] : 0;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={item.href === here ? "page" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{item.label}</span>
                      {count > 0 && (
                        <span className="anc-social-count">
                          {count}
                          <span className="visually-hidden"> unread</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
