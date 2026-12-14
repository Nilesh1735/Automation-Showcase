import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { supabasePublishableKey, supabaseSecretKey, supabaseUrl } from "@/lib/env";

/** A client acting as the signed-in staff member, so the database's policies apply. */
export async function staffClient() {
  const store = await cookies();
  // Supabase reads the clock to check the session; io() keeps that read out of prefetches (Next.js partial prefetching).
  await io();
  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          for (const { name, value, options } of items) store.set(name, value, options);
        } catch {
          // Server Components can't set cookies; the proxy refreshes the session instead.
        }
      }
    }
  });
}

/**
 * The server's own client with the secret key. It skips the database's policies, so only call it after the
 * request has been checked (a valid table code, a verified order token).
 */
export function serviceClient() {
  return createClient(supabaseUrl(), supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

/** A throwaway client for checking a staff member's current password: its session is never kept. */
export function passwordCheckClient() {
  return createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}
