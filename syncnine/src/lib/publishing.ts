import "server-only";
import { collabNeedsPage } from "@/lib/collabs";
import { facebookAccount, instagramAccount } from "@/lib/connections";
import { addLog } from "@/lib/logs";
import { explainGraphError, type GraphResult } from "@/lib/meta/graph";
import {
  type ContainerInput,
  createInstagramContainer,
  instagramContainerStatus,
  instagramPermalink,
  publishFacebookAlbum,
  publishFacebookPhoto,
  publishFacebookText,
  publishFacebookVideo,
  publishInstagramContainer
} from "@/lib/meta/social";
import { signedMediaUrls } from "@/lib/storage";
import { serviceClient } from "@/lib/supabase/server";

export type PostKind = "text" | "photo" | "video" | "reel" | "story" | "carousel";
export const postKindNames: Record<PostKind, string> = {
  text: "Text only",
  photo: "Photo",
  video: "Video",
  reel: "Reel",
  story: "Story",
  carousel: "Carousel"
};
export type MediaItem = { path: string; mime: string };

export type PostRow = {
  id: string;
  channel: "instagram" | "facebook";
  kind: PostKind;
  caption: string;
  media: MediaItem[];
  status: string;
  publish_at: string | null;
  repeat_weekly: boolean;
  container_id: string | null;
  attempts: number;
  /** Instagram accounts invited to co-author it. */
  collaborators: string[];
  paid_partnership: boolean;
};

/** The columns a post needs to go out. */
export const publishColumns =
  "id, channel, kind, caption, media, status, publish_at, repeat_weekly, container_id, attempts, collaborators, paid_partnership";

/** What stops a post going to a channel, or "" when nothing does. Pure, so it is unit tested. */
export function postProblem(channel: "instagram" | "facebook", kind: PostKind, media: MediaItem[], caption: string) {
  const images = media.filter((item) => item.mime.startsWith("image/"));
  const videos = media.filter((item) => item.mime.startsWith("video/"));
  if (kind === "text") {
    if (channel === "instagram") return "Instagram posts need a photo or video.";
    return caption.trim() ? "" : "Write something to post.";
  }
  if (kind === "photo" && (images.length !== 1 || videos.length > 0)) return "Choose one photo.";
  if ((kind === "video" || kind === "reel") && (videos.length !== 1 || images.length > 0)) return "Choose one video.";
  if (kind === "story") {
    if (channel === "facebook") return "Stories go to Instagram only.";
    if (media.length !== 1) return "Choose one photo or video for a story.";
  }
  if (kind === "reel" && channel === "facebook") return "Reels go to Instagram only. Post the video as a Video.";
  if (kind === "carousel") {
    if (media.length < 2 || media.length > 10) return "A carousel needs 2 to 10 photos or videos.";
    if (channel === "facebook" && videos.length > 0) return "Facebook multi-photo posts take photos only.";
  }
  if (channel === "instagram" && images.some((item) => item.mime !== "image/jpeg")) {
    return "Instagram takes JPEG photos only.";
  }
  if (caption.length > 2200) return "Keep the caption under 2,200 characters.";
  return "";
}

type Outcome =
  | { state: "published"; metaId: string; permalink: string }
  | { state: "waiting"; containerId: string }
  | { state: "failed"; error: string };

function failed(result: GraphResult<unknown>): Outcome {
  return { state: "failed", error: result.ok ? "Unknown problem." : explainGraphError(result.error) };
}

async function publishToFacebook(post: PostRow, links: Map<string, string>): Promise<Outcome> {
  const account = await facebookAccount();
  if (!account) return { state: "failed", error: "Facebook isn't connected." };
  const urls = post.media.map((item) => links.get(item.path) ?? "");
  if (urls.some((url) => !url)) return { state: "failed", error: "A file for this post is missing from storage." };
  let result: GraphResult<{ id: string; post_id?: string }>;
  if (post.kind === "text") result = await publishFacebookText(account, post.caption);
  else if (post.kind === "photo") result = await publishFacebookPhoto(account, urls[0] ?? "", post.caption);
  else if (post.kind === "carousel") result = await publishFacebookAlbum(account, urls, post.caption);
  else result = await publishFacebookVideo(account, urls[0] ?? "", post.caption);
  if (!result.ok) return failed(result);
  const metaId = result.data.post_id ?? result.data.id;
  return { state: "published", metaId, permalink: `https://www.facebook.com/${metaId}` };
}

/**
 * Instagram publishing in two steps: a media container, then media_publish once Meta has finished processing it.
 * Photos are usually ready at once; videos take a while, so the post waits and the next scheduler run checks again.
 */
async function publishToInstagram(post: PostRow, links: Map<string, string>): Promise<Outcome> {
  const account = await instagramAccount();
  if (!account) return { state: "failed", error: "Instagram isn't connected." };
  const collab = { collaborators: post.collaborators, paidPartnership: post.paid_partnership };
  if ((post.collaborators.length > 0 || post.paid_partnership) && account.login !== "facebook") {
    return { state: "failed", error: collabNeedsPage };
  }
  let containerId = post.container_id;
  if (!containerId) {
    const urls = post.media.map((item) => links.get(item.path) ?? "");
    if (urls.some((url) => !url)) return { state: "failed", error: "A file for this post is missing from storage." };
    let input: ContainerInput;
    if (post.kind === "carousel") {
      const children: string[] = [];
      for (const [index, item] of post.media.entries()) {
        const child = await createInstagramContainer(account, {
          kind: item.mime.startsWith("video/") ? "video" : "image",
          url: urls[index] ?? "",
          carouselItem: true
        });
        if (!child.ok) return failed(child);
        children.push(child.data.id);
      }
      input = { kind: "carousel", children, caption: post.caption, ...collab };
    } else if (post.kind === "story") {
      input = { kind: "story", url: urls[0] ?? "", isVideo: Boolean(post.media[0]?.mime.startsWith("video/")) };
    } else if (post.kind === "photo") {
      input = { kind: "image", url: urls[0] ?? "", caption: post.caption, ...collab };
    } else {
      input = { kind: "reel", url: urls[0] ?? "", caption: post.caption, ...collab };
    }
    const container = await createInstagramContainer(account, input);
    if (!container.ok) return failed(container);
    containerId = container.data.id;
  }
  const status = await instagramContainerStatus(account, containerId);
  if (!status.ok) return failed(status);
  const code = status.data.status_code ?? "";
  if (code === "IN_PROGRESS") return { state: "waiting", containerId };
  if (code === "ERROR" || code === "EXPIRED") {
    return { state: "failed", error: `Instagram couldn't process the media (${status.data.status ?? code}).` };
  }
  const published = await publishInstagramContainer(account, containerId);
  if (!published.ok) return failed(published);
  const link = await instagramPermalink(account, published.data.id);
  return { state: "published", metaId: published.data.id, permalink: link.ok ? (link.data.permalink ?? "") : "" };
}

/** Publishes one post now (or moves it along if Instagram is still processing it). Never throws. */
export async function publishPost(post: PostRow) {
  const db = serviceClient();
  const links = await signedMediaUrls(
    post.media.map((item) => item.path),
    6 * 3600
  );
  let outcome: Outcome;
  try {
    outcome =
      post.channel === "facebook" ? await publishToFacebook(post, links) : await publishToInstagram(post, links);
  } catch (error) {
    outcome = { state: "failed", error: error instanceof Error ? error.message : "Unknown problem." };
  }
  const attempts = post.attempts + 1;
  if (outcome.state === "waiting") {
    // Give a video up to about 30 scheduler runs (30 minutes) to finish processing.
    if (attempts >= 30) outcome = { state: "failed", error: "Instagram took too long to process the video." };
    else {
      await db
        .from("posts")
        .update({ status: "publishing", container_id: outcome.containerId, attempts })
        .eq("id", post.id);
      return outcome;
    }
  }
  if (outcome.state === "published") {
    const now = new Date();
    await db
      .from("posts")
      .update({
        status: "published",
        meta_id: outcome.metaId,
        permalink: outcome.permalink,
        published_at: now.toISOString(),
        error: "",
        attempts
      })
      .eq("id", post.id);
    await addLog("posting", `A ${post.kind} was published.`, { channel: post.channel });
    if (post.repeat_weekly && post.publish_at) await scheduleNextWeek(post);
  } else {
    await db
      .from("posts")
      .update({ status: "failed", error: outcome.error.slice(0, 500), attempts, container_id: null })
      .eq("id", post.id);
    await addLog("posting", `A ${post.kind} failed: ${outcome.error}`, { channel: post.channel, level: "error" });
  }
  return outcome;
}

async function scheduleNextWeek(post: PostRow) {
  const next = new Date(new Date(post.publish_at ?? Date.now()).getTime() + 7 * 24 * 60 * 60_000);
  const db = serviceClient();
  const { data: original } = await db.from("posts").select("group_id, created_by").eq("id", post.id).maybeSingle();
  await db.from("posts").insert({
    group_id: original?.group_id,
    channel: post.channel,
    kind: post.kind,
    caption: post.caption,
    media: post.media,
    status: "scheduled",
    publish_at: next.toISOString(),
    repeat_weekly: true,
    collaborators: post.collaborators,
    paid_partnership: post.paid_partnership,
    created_by: original?.created_by ?? null
  });
}
