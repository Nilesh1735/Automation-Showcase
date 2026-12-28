"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const scopes: Record<"inbox" | "comments" | "quiet", string[]> = {
  inbox: ["messages", "conversations"],
  comments: ["comments"],
  quiet: []
};

/** Tells `onChange` which tables changed, from the database itself, and links up again when the line drops. */
function listen(onChange: (tables: string[]) => void) {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let gap = 2000;
  let over = false;
  const open = () => {
    if (over) return;
    socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/live`);
    socket.onopen = () => {
      gap = 2000;
    };
    socket.onmessage = (event) => {
      try {
        onChange(JSON.parse(String(event.data)));
      } catch {
        // Not ours.
      }
    };
    socket.onclose = () => {
      retry = setTimeout(open, gap);
      gap = Math.min(gap * 2, 60_000);
    };
  };
  open();
  return () => {
    over = true;
    clearTimeout(retry);
    socket?.close();
  };
}

/**
 * Keeps a page current: database changes re-render it within a moment (at most every 2 seconds), and it also checks
 * every 30 seconds and when the window comes back into focus, in case the live link drops.
 */
export function LiveRefresh({ scope }: { scope: keyof typeof scopes }) {
  const router = useRouter();
  useEffect(() => {
    // At most one refresh every 2 seconds: a burst of messages shows within moments, and a flood can neither
    // hold the page still nor make every open screen reload for each message.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          last = Date.now();
          router.refresh();
        },
        Math.max(500, last + 2000 - Date.now())
      );
    };
    const tables = scopes[scope];
    // `next dev` has no live link, so there it's the check every 30 seconds.
    const stop =
      tables.length > 0 && process.env.NODE_ENV === "production"
        ? listen((changed) => {
            if (tables.some((table) => changed.includes(table))) schedule();
          })
        : undefined;
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 30_000);
    window.addEventListener("focus", schedule);
    return () => {
      clearTimeout(timer);
      timer = undefined;
      window.clearInterval(poll);
      window.removeEventListener("focus", schedule);
      stop?.();
    };
  }, [router, scope]);
  return null;
}
