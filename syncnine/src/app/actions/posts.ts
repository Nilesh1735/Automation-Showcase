"use server";

import { refresh } from "next/cache";
import { atNames, collabNeedsPage, readCollaborators } from "@/lib/collabs";
import { instagramAccount } from "@/lib/connections";
import { zonedTimeToUtc } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid, stillUploading, uploadedFiles } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { type PostKind, type PostRow, postKindNames, postProblem, publishColumns, publishPost } from "@/lib/publishing";
import { getSettings } from "@/lib/settings";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const adminsOnly = "Only owners and admins can post.";
const kinds = new Set(Object.keys(postKindNames));
const channelNames = { instagram: "Instagram", facebook: "Facebook" } as const;
type Social = keyof typeof channelNames;

/** A post to Instagram, Facebook or both: published now, scheduled, or kept as a draft. */
export async function createPostAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await staffWithRole("admin");
  if (!staff) return failed(adminsOnly);
  if (stillUploading(form)) return failed("Wait for the files to finish uploading.");
  const channels = [...new Set(form.getAll("channel"))].filter(
    (value): value is Social => value === "instagram" || value === "facebook"
  );
  if (channels.length === 0) return failed("Choose where to post.");
  const kind = field(form, "kind", 20) as PostKind;
  if (!kinds.has(kind)) return failed("Choose what kind of post it is.");
  const caption = field(form, "caption", 2300);
  const media = uploadedFiles(form, "media", 10).map(({ path, mime }) => ({ path, mime }));
  for (const channel of channels) {
    const problem = postProblem(channel, kind, media, caption);
    if (problem) return failed(channels.length > 1 ? `${channelNames[channel]}: ${problem}` : problem);
  }
  let collaborators: string[] = [];
  const typed = field(form, "collaborators", 300);
  const paidPartnership = form.get("paid_partnership") === "on";
  if (form.get("collab") === "1" && !typed) return failed("Add at least one account to invite.");
  if (channels.includes("instagram") && (typed || paidPartnership)) {
    if (kind === "story") return failed("Instagram doesn't take collaborators on stories.");
    const account = await instagramAccount();
    if (account?.login !== "facebook") return failed(collabNeedsPage);
    const read = readCollaborators(typed, account.username);
    if ("problem" in read) return failed(read.problem);
    collaborators = read.names;
  }
  const when = field(form, "when", 10);
  const settings = await getSettings();
  let publishAt: Date | null = new Date();
  if (when === "later") {
    publishAt = zonedTimeToUtc(field(form, "publish_at", 20), settings.time_zone);
    if (!publishAt || publishAt.getTime() < Date.now() + 60_000)
      return failed("Choose a time at least a minute from now.");
    if (publishAt.getTime() > Date.now() + 75 * 24 * 60 * 60_000) return failed("Schedule up to 75 days ahead.");
  } else if (when === "draft") publishAt = null;
  else if (when !== "now") return failed("Choose when to post.");
  const status = when === "draft" ? "draft" : when === "now" ? "publishing" : "scheduled";
  const groupId = crypto.randomUUID();
  const { data: rows, error } = await serviceClient()
    .from("posts")
    .insert(
      channels.map((channel) => ({
        group_id: groupId,
        channel,
        kind,
        caption,
        media,
        status,
        publish_at: publishAt?.toISOString() ?? null,
        repeat_weekly: when === "later" && form.get("repeat_weekly") === "on",
        collaborators: channel === "instagram" ? collaborators : [],
        paid_partnership: channel === "instagram" && paidPartnership,
        created_by: staff.userId
      }))
    )
    .select(publishColumns);
  if (error || !rows) return failed();
  if (when !== "now") {
    refresh();
    return done(when === "draft" ? "Saved as a draft." : "Scheduled. It shows on the content calendar.");
  }
  const results = await Promise.all(
    (rows as PostRow[]).map(async (row) => ({ channel: row.channel, outcome: await publishPost(row) }))
  );
  refresh();
  const lines = results.map(({ channel, outcome }) =>
    outcome.state === "published"
      ? `${channelNames[channel]}: published${channel === "instagram" && collaborators.length > 0 ? `, with an invite to ${atNames(collaborators)}` : ""}.`
      : outcome.state === "waiting"
        ? `${channelNames[channel]}: Instagram is processing the video. It publishes within a few minutes.`
        : `${channelNames[channel]}: ${outcome.error}`
  );
  return results.some(({ outcome }) => outcome.state === "failed") ? failed(lines.join(" ")) : done(lines.join(" "));
}

async function postFor(form: FormData) {
  const id = form.get("post");
  if (!isUuid(id)) return null;
  const { data } = await serviceClient().from("posts").select(publishColumns).eq("id", id).maybeSingle();
  return data as PostRow | null;
}

/** Stops a scheduled post (and its weekly repeats). */
export async function cancelPostAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const post = await postFor(form);
  if (!post) return failed("That post wasn't found.");
  const { data } = await serviceClient()
    .from("posts")
    .update({ status: "cancelled", repeat_weekly: false })
    .eq("id", post.id)
    .in("status", ["scheduled", "draft"])
    .select("id");
  if (!data?.length) return failed("It is already publishing or done.");
  await addLog("posting", `A scheduled ${post.kind} was cancelled.`, { channel: post.channel });
  refresh();
  return done("Cancelled.");
}

/** Tries a failed, cancelled or stuck post again, now. Drafts go out now too. */
export async function retryPostAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const post = await postFor(form);
  if (!post) return failed("That post wasn't found.");
  if (!["failed", "cancelled", "draft", "publishing"].includes(post.status))
    return failed("It is already scheduled or published.");
  const problem = postProblem(post.channel, post.kind, post.media, post.caption);
  if (problem) return failed(problem);
  const { data } = await serviceClient()
    .from("posts")
    .update({ status: "publishing", container_id: null, attempts: 0, error: "", publish_at: new Date().toISOString() })
    .eq("id", post.id)
    .eq("status", post.status)
    .select("id");
  if (!data?.length) return failed("It changed meanwhile. Reload and try again.");
  const outcome = await publishPost({
    ...post,
    status: "publishing",
    container_id: null,
    attempts: 0,
    publish_at: new Date().toISOString()
  });
  refresh();
  if (outcome.state === "failed") return failed(outcome.error);
  return done(
    outcome.state === "waiting" ? "Instagram is processing the video. It publishes within a few minutes." : "Published."
  );
}

/** Removes a draft, cancelled or failed post from SyncNine (published posts stay on Instagram or Facebook). */
export async function deletePostAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const post = await postFor(form);
  if (!post) return failed("That post wasn't found.");
  const { data } = await serviceClient()
    .from("posts")
    .delete()
    .eq("id", post.id)
    .in("status", ["draft", "cancelled", "failed"])
    .select("id");
  if (!data?.length) return failed("Only drafts, cancelled and failed posts can be removed.");
  refresh();
  return done("Removed.");
}
