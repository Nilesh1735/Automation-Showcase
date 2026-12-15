import type { SupabaseClient } from "@supabase/supabase-js";

export type StandBrand = { name: string; logoUrl: string | null };

/** The client's name and logo. Reads the logo defensively, since the column may not exist yet; a missing one falls back to the name. */
export async function loadStandBrand(client: Pick<SupabaseClient, "from">): Promise<StandBrand> {
  const withLogo = await client.from("settings").select("restaurant_name, logo_url").eq("id", true).maybeSingle();
  if (!withLogo.error) {
    const row = withLogo.data as { restaurant_name?: string; logo_url?: string | null } | null;
    const logo = row?.logo_url?.trim();
    return { name: row?.restaurant_name ?? "", logoUrl: logo?.startsWith("https://") ? logo : null };
  }
  const plain = await client.from("settings").select("restaurant_name").eq("id", true).maybeSingle();
  return { name: (plain.data as { restaurant_name?: string } | null)?.restaurant_name ?? "", logoUrl: null };
}
