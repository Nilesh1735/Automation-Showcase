import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { supabasePublishableKey, supabaseSecretKey, supabaseUrl } from "@/lib/env";
import { cookieOptions } from "@/lib/supabase/cookies";
import { timedFetch } from "@/lib/supabase/fetch";

/** A client acting as the signed-in staff member, so the database's policies apply. */
export async function staffClient() {
  const store = await cookies();
  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    global: { fetch: timedFetch },
    cookieOptions,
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

let shared: { url: string; key: string; client: ReturnType<typeof makeServiceClient> } | null = null;

function makeServiceClient(url: string, key: string) {
  return createClient(url, key, {
    global: { fetch: timedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

/**
 * The server's own client with the secret key. It skips the database's policies, so only call it after the request
 * has been checked: a signed-in staff member with the right role, a webhook with Meta's signature, the cron secret.
 */
export function serviceClient() {
  const url = supabaseUrl();
  const key = supabaseSecretKey();
  if (shared && shared.url === url && shared.key === key) return shared.client;
  const client = makeServiceClient(url, key);
  shared = { url, key, client };
  return client;
}

export type ServiceClient = ReturnType<typeof serviceClient>;

/** A throwaway client for checking a staff member's current password: its session is never kept. */
export function passwordCheckClient() {
  return createClient(supabaseUrl(), supabasePublishableKey(), {
    global: { fetch: timedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}
