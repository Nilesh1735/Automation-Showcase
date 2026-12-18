"use client";

import { type RefObject, useEffect } from "react";

/** Runs `onReset` when the form holding `anchor` is reset (ActionForm resets after a new item is saved). */
export function useFormReset(anchor: RefObject<HTMLElement | null>, onReset: () => void) {
  useEffect(() => {
    const element = anchor.current;
    const form = element && "form" in element ? (element.form as HTMLFormElement | null) : element?.closest("form");
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, [anchor, onReset]);
}
