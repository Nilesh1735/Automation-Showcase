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
  X,
  Zap
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ResetButton, SampleState } from "@/components/samples/SampleUi";
import { Collabs } from "@/components/samples/social/Collabs";
import { Comments } from "@/components/samples/social/Comments";
import { FacebookSettings, InstagramSettings } from "@/components/samples/social/Connect";
import { Inbox } from "@/components/samples/social/Inbox";
import { LeadSettings } from "@/components/samples/social/LeadSettings";
import { FollowUps, Leads } from "@/components/samples/social/Leads";
import { ContentCalendar, CrossPost, InstagramContent } from "@/components/samples/social/Posting";
import { Rules } from "@/components/samples/social/Rules";
import type { ViewId, ViewProps } from "@/components/samples/social/shared";
import { ApiSetup, Campaigns, DirectMessage, Flows, Templates } from "@/components/samples/social/WhatsApp";
import { socialStore, useSampleData } from "@/components/samples/useSampleData";
import { type Channel, publishDue, unreadCount } from "@/lib/samples/social";

type NavItem = { id: ViewId; label: string; icon: LucideIcon; unread?: Channel };

/** The menu, in the same order as the SyncNine app: Leads, WhatsApp, Instagram, Facebook and Cross-post. */
const groups: { id: string; name: string; items: NavItem[] }[] = [
  {
    id: "leads",
    name: "Leads",
    items: [
      { id: "leads", label: "Leads", icon: UserPlus },
      { id: "follow-ups", label: "Follow-ups", icon: CalendarClock },
      { id: "lead-settings", label: "Lead settings", icon: SlidersHorizontal }
    ]
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    items: [
      { id: "wa-chat", label: "Live chat", icon: MessageSquare, unread: "whatsapp" },
      { id: "wa-direct", label: "Direct message", icon: Send },
      { id: "wa-campaigns", label: "Bulk campaigns", icon: Megaphone },
      { id: "wa-rules", label: "Automation rules", icon: Zap },
      { id: "wa-templates", label: "Templates", icon: LayoutTemplate },
      { id: "wa-flows", label: "WhatsApp flows", icon: Layers },
      { id: "wa-setup", label: "API setup", icon: SlidersHorizontal }
    ]
  },
  {
    id: "instagram",
    name: "Instagram",
    items: [
      { id: "ig-messages", label: "Direct messages", icon: Send, unread: "instagram" },
      { id: "ig-comments", label: "Comments", icon: MessageCircle },
      { id: "ig-content", label: "Content", icon: Image },
      { id: "ig-collabs", label: "Brand collabs", icon: Handshake },
      { id: "ig-rules", label: "Automation rules", icon: Zap },
      { id: "ig-settings", label: "Connect and settings", icon: SlidersHorizontal }
    ]
  },
  {
    id: "facebook",
    name: "Facebook",
    items: [
      { id: "fb-messages", label: "Messages", icon: MessageSquare, unread: "facebook" },
      { id: "fb-comments", label: "Comments", icon: MessageCircle },
      { id: "fb-rules", label: "Automation rules", icon: Zap },
      { id: "fb-settings", label: "Connect and settings", icon: SlidersHorizontal }
    ]
  },
  {
    id: "posting",
    name: "Cross-post",
    items: [
      { id: "cross-post", label: "Cross-post", icon: Share2 },
      { id: "calendar", label: "Content calendar", icon: CalendarDays }
    ]
  }
];

function View({ view, ...props }: ViewProps & { view: ViewId; headingRef: React.Ref<HTMLHeadingElement> }) {
  switch (view) {
    case "leads":
      return <Leads {...props} />;
    case "follow-ups":
      return <FollowUps {...props} />;
    case "lead-settings":
      return <LeadSettings {...props} />;
    case "wa-chat":
      return <Inbox channel="whatsapp" {...props} />;
    case "wa-direct":
      return <DirectMessage {...props} />;
    case "wa-campaigns":
      return <Campaigns {...props} />;
    case "wa-rules":
      return <Rules channel="whatsapp" {...props} />;
    case "wa-templates":
      return <Templates {...props} />;
    case "wa-flows":
      return <Flows {...props} />;
    case "wa-setup":
      return <ApiSetup {...props} />;
    case "ig-messages":
      return <Inbox channel="instagram" {...props} />;
    case "ig-comments":
      return <Comments channel="instagram" {...props} />;
    case "ig-content":
      return <InstagramContent {...props} />;
    case "ig-collabs":
      return <Collabs {...props} />;
    case "ig-rules":
      return <Rules channel="instagram" {...props} />;
    case "ig-settings":
      return <InstagramSettings {...props} />;
    case "fb-messages":
      return <Inbox channel="facebook" {...props} />;
    case "fb-comments":
      return <Comments channel="facebook" {...props} />;
    case "fb-rules":
      return <Rules channel="facebook" {...props} />;
    case "fb-settings":
      return <FacebookSettings {...props} />;
    case "cross-post":
      return <CrossPost {...props} />;
    default:
      return <ContentCalendar {...props} />;
  }
}

/** The visitor side of the social inbox: a menu by channel beside the chosen page. */
export function SocialSample() {
  const { data, status, update, reset } = useSampleData(socialStore);
  const [{ view, openId }, setPlace] = useState<{ view: ViewId; openId: string }>({ view: "wa-chat", openId: "" });
  const [menuOpen, setMenuOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const menuId = useId();
  const loaded = data !== null;

  // Scheduled posts whose time has passed are published, as the real scheduler would have done.
  useEffect(() => {
    if (loaded) update((current) => publishDue(current, new Date()));
  }, [loaded, update]);

  const go = useCallback((next: ViewId, id = "") => {
    moved.current = true;
    setPlace({ view: next, openId: id });
    setMenuOpen(false);
  }, []);

  // After the visitor picks a page or opens a lead, move focus to its heading so keyboard and screen reader users land on it.
  const place = `${view} ${openId}`;
  useEffect(() => {
    if (moved.current && place) {
      moved.current = false;
      heading.current?.focus();
    }
  }, [place]);

  const current = groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name }))).find((item) => item.id === view);

  return (
    <SampleState status={status}>
      {data && (
        <>
          <div className="anc-sample anc-social">
            <nav className="anc-social-nav" aria-label="SyncNine">
              <button
                type="button"
                className="anc-button anc-button-small anc-button-ghost anc-social-menu"
                aria-expanded={menuOpen}
                aria-controls={menuId}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                {menuOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
                <span>
                  Menu<span className="anc-social-menu-current">: {current ? `${current.group}, ${current.label}` : ""}</span>
                </span>
              </button>
              <div id={menuId} className={`anc-social-groups${menuOpen ? " is-open" : ""}`}>
                {groups.map((group) => (
                  <div key={group.id} className="anc-social-group">
                    <p id={`${menuId}-${group.id}`}>{group.name}</p>
                    <ul aria-labelledby={`${menuId}-${group.id}`}>
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const unread = item.unread ? unreadCount(data, item.unread) : 0;
                        return (
                          <li key={item.id}>
                            <button type="button" aria-current={view === item.id ? "page" : undefined} onClick={() => go(item.id)}>
                              <Icon size={17} aria-hidden="true" />
                              <span>{item.label}</span>
                              {unread > 0 && (
                                <span className="anc-social-count">
                                  {unread}
                                  <span className="visually-hidden"> unread</span>
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </nav>
            <div className="anc-social-main" key={place}>
              <View view={view} data={data} update={update} go={go} openId={openId} headingRef={heading} />
            </div>
          </div>
          <div className="anc-sample-foot">
            <ResetButton onReset={reset} />
          </div>
        </>
      )}
    </SampleState>
  );
}
