"use client";

import { useState } from "react";

/** A value to copy into Meta's dashboard, with a Copy button. */
export function CopyText({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="anc-fields">
      <span className="anc-label">{label}</span>
      <div className="anc-copy">
        <code>{value}</code>
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
          <span className="visually-hidden"> {label}</span>
        </button>
      </div>
    </div>
  );
}
