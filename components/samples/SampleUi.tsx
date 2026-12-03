"use client";

import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import type { SampleStatus } from "@/components/samples/useSampleData";

/** Small pieces shared by the sample builds and their admins. */

/** Shown while the sample reads its data from the browser, and when the browser won't let it save. */
export function SampleState({ status, children }: { status: SampleStatus; children: ReactNode }) {
  if (status === "loading") {
    return (
      <p className="anc-sample-empty" role="status">
        Loading the sample…
      </p>
    );
  }
  return (
    <>
      {status === "unsaved" && (
        <p className="anc-sample-warning" role="status">
          Your browser isn&apos;t letting this page save, so your changes will reset when you leave.
        </p>
      )}
      {children}
    </>
  );
}

/** Reset with an inline confirmation, so one stray click doesn't clear a visitor's changes. */
export function ResetButton({ onReset, label = "Reset the sample" }: { onReset: () => void; label?: string }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  if (asking) {
    return (
      <div className="anc-reset">
        <span>This clears your changes in this browser.</span>
        <button
          type="button"
          className="anc-button anc-button-small"
          onClick={() => {
            onReset();
            setAsking(false);
            setDone(true);
          }}
        >
          Reset now
        </button>
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => setAsking(false)}>
          Keep my changes
        </button>
      </div>
    );
  }
  return (
    <div className="anc-reset">
      <button
        type="button"
        className="anc-button anc-button-small anc-button-ghost"
        onClick={() => {
          setDone(false);
          setAsking(true);
        }}
      >
        {label}
      </button>
      {done && <span role="status">Back to the starting data.</span>}
    </div>
  );
}

export type Tab = { id: string; label: string; content: ReactNode };

/** Tabs with arrow-key, Home and End support (WAI-ARIA tabs pattern). */
export function Tabs({ tabs, label }: { tabs: Tab[]; label: string }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const base = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const focusTab = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (!tab) return;
    setActive(tab.id);
    buttons.current[(index + tabs.length) % tabs.length]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    focusTab(target);
  };

  return (
    <div className="anc-tabs">
      <div className="anc-tab-list" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${base}-${tab.id}-tab`}
            aria-selected={tab.id === active}
            aria-controls={`${base}-${tab.id}-panel`}
            tabIndex={tab.id === active ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${base}-${tab.id}-panel`}
          aria-labelledby={`${base}-${tab.id}-tab`}
          hidden={tab.id !== active}
          className="anc-tab-panel"
        >
          {tab.id === active && tab.content}
        </div>
      ))}
    </div>
  );
}

/** A short "Saved." message after a form is saved, announced to screen readers. */
export function useSavedNote() {
  const [note, setNote] = useState("");
  return {
    note: note ? (
      <span className="anc-saved" role="status">
        {note}
      </span>
    ) : (
      <span className="anc-saved" role="status" />
    ),
    show: (text = "Saved.") => setNote(text),
    clear: () => setNote("")
  };
}
