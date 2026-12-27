"use client";

import { type FormEvent, startTransition, useActionState } from "react";
import type { KeyState } from "@/app/actions/clients";
import { CopyText } from "@/components/CopyText";

/**
 * Makes the licence key a client's copy checks in with. The key is shown here once: the console keeps only its hash,
 * so a lost key means making a new one (the old one stops working).
 */
export function LicenceKey({
  action,
  clientId,
  hasKey
}: {
  action: (state: KeyState, form: FormData) => Promise<KeyState>;
  clientId: string;
  hasKey: boolean;
}) {
  const [state, run, pending] = useActionState(action, { error: "" });
  const submitted = (data: FormData) => {
    if (pending) return;
    if (
      (hasKey || state.key) &&
      !window.confirm("Make a new key? The old key stops working until the copy has the new one.")
    )
      return;
    startTransition(() => run(data));
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitted(new FormData(event.currentTarget));
  };
  return (
    <div className="anc-fields">
      {state.key && (
        <>
          <CopyText label="Licence key (shown only now)" value={state.key} />
          <p className="anc-field-help">
            Copy it now. It won&apos;t be shown again. On the client&apos;s copy, run the command below from its folder
            and paste the key when asked.
          </p>
          <CopyText label="Command" value="npx wrangler secret put LICENSE_KEY" />
        </>
      )}
      <form action={submitted} onSubmit={onSubmit} aria-busy={pending}>
        <input type="hidden" name="client" value={clientId} />
        <div className="anc-form-actions">
          <button
            type="submit"
            className={`anc-button anc-button-small${hasKey || state.key ? " anc-button-ghost" : ""}`}
            disabled={pending}
          >
            {pending ? "Making..." : hasKey || state.key ? "Make a new key" : "Make a licence key"}
          </button>
        </div>
        <p className={`anc-feedback${state.error ? " is-error" : ""}`} role="status">
          {state.error || (state.key ? "New key made." : "")}
        </p>
      </form>
    </div>
  );
}
