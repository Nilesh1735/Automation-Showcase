"use client";

import { type FormEvent, type ReactNode, startTransition, useActionState, useEffect, useRef } from "react";
import type { FormState } from "@/lib/forms";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  /** The submit button's words. Leave out to supply your own buttons in children. */
  submit?: string;
  busy?: string;
  className?: string;
  buttonClass?: string;
  /** Asks first (for deletes and sends that cost money). */
  confirm?: string;
  /** Clears the fields after it works (new items, messages). Settings keep theirs. */
  resetOnDone?: boolean;
  label?: string;
  footer?: ReactNode;
};

/**
 * A form run by a server action. Fields keep what was typed when the action answers with an error, and its answer
 * is read out from a status line that is always in the page.
 */
export function ActionForm({
  action,
  children,
  submit,
  busy = "Saving...",
  className = "anc-settings-form anc-fields",
  buttonClass = "anc-button anc-button-small",
  confirm,
  resetOnDone,
  label,
  footer
}: Props) {
  const [state, run, pending] = useActionState(action, { error: "" });
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.done && resetOnDone && state.at) form.current?.reset();
  }, [state, resetOnDone]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    if (confirm && !window.confirm(confirm)) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter instanceof HTMLButtonElement ? submitter : null);
    startTransition(() => run(data));
  };

  return (
    <form ref={form} className={className} onSubmit={onSubmit} aria-label={label} aria-busy={pending}>
      {children}
      {(submit || footer) && (
        <div className="anc-form-actions">
          {submit && (
            <button type="submit" className={buttonClass} disabled={pending}>
              {pending ? busy : submit}
            </button>
          )}
          {footer}
        </div>
      )}
      <p className={`anc-feedback${state.error ? " is-error" : ""}`} role="status">
        {state.error || state.done || ""}
      </p>
    </form>
  );
}
