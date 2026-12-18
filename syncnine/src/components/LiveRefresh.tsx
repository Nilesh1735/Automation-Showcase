"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { browserClient } from "@/lib/supabase/browser";

const scopes = {
  inbox: ["messages", "conversations"],
  comments: ["comments"],
  quiet: []
} as const;

/**
 * Keeps a page current: database changes (Supabase Realtime) re-render it within a moment (at most every 2 seconds), and it also checks every
 * 30 seconds and when the window comes back into focus, in case the live link drops.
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
    const supabase = browserClient();
    const tables = scopes[scope];
    let channel = tables.length > 0 ? supabase.channel(`syncnine-${scope}`) : null;
    for (const table of tables) {
      channel = channel?.on("postgres_changes", { event: "*", schema: "public", table }, schedule) ?? null;
    }
    channel?.subscribe();
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 30_000);
    window.addEventListener("focus", schedule);
    return () => {
      clearTimeout(timer);
      timer = undefined;
      window.clearInterval(poll);
      window.removeEventListener("focus", schedule);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [router, scope]);
  return null;
}
