import Link from "next/link";
import type { ReactNode } from "react";
import { LinkBusy } from "@/components/LinkBusy";

/** Pieces every page shares: the title row, counts, status pills, notices and dates. */

export function ViewHead({ title, text, actions }: { title: string; text: string; actions?: ReactNode }) {
  return (
    <div className="anc-social-head">
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {actions && <div className="anc-social-actions">{actions}</div>}
    </div>
  );
}

export function Stats({ items, label }: { items: [string, string | number][]; label: string }) {
  return (
    <dl className="anc-stats" aria-label={label}>
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ink for what's live, red only for what needs attention, plain for the rest. */
export function Pill({ tone = "plain", children }: { tone?: "plain" | "ink" | "red"; children: ReactNode }) {
  return <span className={`anc-pill${tone === "ink" ? " is-ink" : tone === "red" ? " is-red" : ""}`}>{children}</span>;
}

/** A line with a link to where it can be fixed. */
export function Notice({ children, href, link }: { children: ReactNode; href?: string; link?: string }) {
  return (
    <div className="anc-howto">
      <p>{children}</p>
      {href && link && (
        <Link className="anc-button anc-button-small anc-button-ghost" href={href}>
          {link}
        </Link>
      )}
    </div>
  );
}

/** The next step of a list that starts with its newest rows. The page stays where it is. */
export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="anc-button anc-button-small anc-button-ghost anc-more" href={href} scroll={false}>
      {children}
      <LinkBusy />
    </Link>
  );
}

/** An empty list's line. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="anc-sample-empty">{children}</p>;
}

/** "16 Dec, 4:05 pm", or "4:05 pm" today, in the workspace's time zone. */
export function when(iso: string | null | undefined, timeZone: string, now = new Date()) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = (value: Date) =>
    value.toLocaleDateString("en-IN", { timeZone, day: "numeric", month: "short", year: "numeric" });
  const time = date.toLocaleTimeString("en-IN", { timeZone, hour: "numeric", minute: "2-digit" });
  if (day(date) === day(now)) return time;
  return `${date.toLocaleDateString("en-IN", { timeZone, day: "numeric", month: "short" })}, ${time}`;
}

/** A search param as one string. */
export function param(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}
