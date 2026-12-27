"use client";

import { createBrowserClient } from "@supabase/ssr";
import { cookieOptions } from "@/lib/supabase/cookies";

let client: ReturnType<typeof createBrowserClient> | null = null;

/** The browser client, for live inbox updates. */
export function browserClient() {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    { cookieOptions }
  );
  return client;
}
