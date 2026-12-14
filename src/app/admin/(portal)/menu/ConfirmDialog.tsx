"use client";

import { useState, useTransition } from "react";
import { Dialog } from "./Dialog";

type Result = { error: string };

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
  danger = true
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<Result>;
  onClose: () => void;
  danger?: boolean;
}) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function confirm() {
    start(async () => {
      const result = await onConfirm();
      if (result.error) setError(result.error);
      else onClose();
    });
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <div className="mt-2 text-sm text-muted">{children}</div>
      {error && (
        <p className="mt-3 text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${danger ? "bg-nonveg text-white hover:brightness-95" : "btn-ink"}`}
          onClick={confirm}
          disabled={pending}
        >
          {pending ? "Working…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
