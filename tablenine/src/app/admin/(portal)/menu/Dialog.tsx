"use client";

import { useEffect, useId, useRef } from "react";

/** A modal built on the native dialog element. Mount it to open it, unmount it to close it. */
export function Dialog({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const unmounting = useRef(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    unmounting.current = false;
    if (!element.open) element.showModal();
    return () => {
      unmounting.current = true;
      element.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={() => {
        if (!unmounting.current) onClose();
      }}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-0 text-ink backdrop:bg-black/40"
    >
      <div className="p-5">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
