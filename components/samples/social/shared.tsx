"use client";

import { type ReactNode, type Ref, useCallback, useState } from "react";
import type { Change, Channel, SocialData } from "@/lib/samples/social";

/** Pieces shared by the social inbox sample's views. */

export type Update = (change: (data: SocialData) => SocialData) => void;

export type ViewId =
  | "leads"
  | "follow-ups"
  | "lead-settings"
  | "wa-chat"
  | "wa-direct"
  | "wa-campaigns"
  | "wa-rules"
  | "wa-templates"
  | "wa-flows"
  | "wa-setup"
  | "ig-messages"
  | "ig-comments"
  | "ig-content"
  | "ig-collabs"
  | "ig-rules"
  | "ig-settings"
  | "fb-messages"
  | "fb-comments"
  | "fb-rules"
  | "fb-settings"
  | "cross-post"
  | "calendar";

/** `go` opens a page, and one lead or chat on it when given its id, which that page gets as `openId`. */
export type ViewProps = { data: SocialData; update: Update; go: (view: ViewId, openId?: string) => void; openId?: string };

export const inboxView: Record<Channel, ViewId> = { whatsapp: "wa-chat", instagram: "ig-messages", facebook: "fb-messages" };

/** The title row of a view: its heading (focused when the visitor switches view), a line about it and its buttons. */
export function ViewHead({
  title,
  text,
  actions,
  headingRef
}: {
  title: string;
  text: string;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="anc-social-head">
      <div>
        <h2 ref={headingRef} tabIndex={-1}>
          {title}
        </h2>
        <p>{text}</p>
      </div>
      {actions && <div className="anc-social-actions">{actions}</div>}
    </div>
  );
}

/** A row of counts, as a description list. */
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

/** Status pills: ink for what's live, red only for what needs attention, plain for the rest. */
export function Pill({ tone = "plain", children }: { tone?: "plain" | "ink" | "red"; children: ReactNode }) {
  return <span className={`anc-pill${tone === "ink" ? " is-ink" : tone === "red" ? " is-red" : ""}`}>{children}</span>;
}

/** Runs an action that may fail, and keeps a line to show the visitor what happened. */
export function useAct(update: Update) {
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const act = useCallback(
    (change: (data: SocialData) => Change) => {
      let outcome: Change | null = null;
      update((current) => {
        outcome = change(current);
        return outcome.data;
      });
      const result = outcome as Change | null;
      if (result?.error) setFeedback({ text: result.error, error: true });
      else if (result?.note) setFeedback({ text: result.note, error: false });
      else setFeedback(null);
      return result;
    },
    [update]
  );
  const say = useCallback((text: string, error = false) => setFeedback(text ? { text, error } : null), []);
  return { act, say, feedback };
}

/** Where useAct's line shows. Always in the page, so screen readers hear each new line. */
export function Feedback({ feedback }: { feedback: { text: string; error: boolean } | null }) {
  return (
    <p className={`anc-feedback${feedback?.error ? " is-error" : ""}`} role="status">
      {feedback?.text ?? ""}
    </p>
  );
}

/** Toggle buttons that filter a list (aria-pressed). */
export function Filters<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="anc-filters">
      <legend className="visually-hidden">{label}</legend>
      {options.map(([id, text]) => (
        <button key={id} type="button" className="anc-chip" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </fieldset>
  );
}

/** "16 Dec, 4:05 pm" or "4:05 pm" today. */
export function when(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}

/** A value for a datetime-local field, an hour from now. */
export function inAnHour() {
  const date = new Date(Date.now() + 60 * 60_000);
  date.setMinutes(0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:00`;
}
