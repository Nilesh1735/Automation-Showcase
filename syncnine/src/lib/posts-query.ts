import "server-only";
import type { PostListRow } from "@/components/PostList";
import { staffClient } from "@/lib/supabase/server";

export const postColumns =
  "id, channel, kind, caption, status, publish_at, published_at, repeat_weekly, permalink, error, media";

/** Posts in one state, newest first. */
export async function postsWith(statuses: string[], channel?: "instagram" | "facebook", limit = 30) {
  const supabase = await staffClient();
  let query = supabase
    .from("posts")
    .select(postColumns)
    .in("status", statuses)
    .order("publish_at", { ascending: statuses.includes("scheduled") })
    .limit(limit);
  if (channel) query = query.eq("channel", channel);
  const { data } = await query;
  return (data ?? []) as PostListRow[];
}
