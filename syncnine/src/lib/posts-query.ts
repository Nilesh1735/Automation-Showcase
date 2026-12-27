import "server-only";
import type { PostListRow } from "@/components/PostList";
import { mustAnswer } from "@/lib/answers";
import { staffClient } from "@/lib/supabase/server";

export const postColumns =
  "id, channel, kind, caption, status, publish_at, published_at, repeat_weekly, permalink, error, media, collaborators, paid_partnership";

/** The same, with Instagram's id for the post, to ask how the invited accounts answered. */
export const collabPostColumns =
  "id, channel, kind, caption, status, publish_at, published_at, repeat_weekly, permalink, error, media, collaborators, paid_partnership, meta_id";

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
  const { data, error } = await query;
  mustAnswer({ error });
  return (data ?? []) as PostListRow[];
}
