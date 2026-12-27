import "server-only";
import type { FacebookAccount, InstagramAccount } from "@/lib/connections";
import { type GraphResult, graph, graphList } from "@/lib/meta/graph";

/* Messaging: Messenger for the Page, and Instagram direct messages ------------------------------------------------- */

/**
 * How a reply goes out, by the time since the customer's last message: a normal response inside 24 hours, a human
 * agent message from 24 hours to 7 days (Meta's Human Agent tag, which needs Meta's approval for the app), and nothing
 * after 7 days.
 */
export type ReplyMode = { messaging_type: "RESPONSE" } | { messaging_type: "MESSAGE_TAG"; tag: "HUMAN_AGENT" };

export type Recipient = { id: string } | { comment_id: string };

export function messengerBody(recipient: Recipient, text: string, mode: ReplyMode = { messaging_type: "RESPONSE" }) {
  return { recipient, message: { text }, ...mode };
}

/** Sends a Messenger message from the Page. */
export function sendFacebookMessage(account: FacebookAccount, recipient: Recipient, text: string, mode?: ReplyMode) {
  return sendMessage(`${account.pageId}/messages`, account.token, "facebook", messengerBody(recipient, text, mode));
}

/**
 * Sends an Instagram direct message. Instagram Login: POST graph.instagram.com/<IG_ID>/messages with the account's
 * token. Facebook Login: the Messenger Platform's /me/messages with the Page's token.
 */
export function sendInstagramMessage(account: InstagramAccount, recipient: Recipient, text: string, mode?: ReplyMode) {
  const path = account.login === "instagram" ? `${account.userId}/messages` : "me/messages";
  return sendMessage(path, account.token, account.host, messengerBody(recipient, text, mode));
}

async function sendMessage(
  path: string,
  token: string,
  host: "facebook" | "instagram",
  body: object
): Promise<GraphResult<{ id: string }>> {
  const result = await graph<{ message_id?: string; recipient_id?: string }>(path, {
    token,
    host,
    json: body,
    sends: true
  });
  if (!result.ok) return result;
  return { ok: true, data: { id: result.data.message_id ?? "" } };
}

/** A Messenger customer's name (Page-scoped id). Empty when Meta won't share it. */
export async function facebookProfile(account: FacebookAccount, psid: string) {
  const result = await graph<{ first_name?: string; last_name?: string; name?: string }>(psid, {
    token: account.token,
    query: { fields: "first_name,last_name" }
  });
  if (!result.ok) return "";
  return [result.data.first_name, result.data.last_name].filter(Boolean).join(" ").slice(0, 120);
}

export type InstagramProfile = { name: string; username: string; followsBusiness: boolean | null };

/**
 * An Instagram customer's name, username and whether they follow the business. Meta shares these only after the
 * person has messaged the account (a comment alone isn't enough), so this is for direct messages.
 */
export async function instagramProfile(account: InstagramAccount, igsid: string): Promise<InstagramProfile | null> {
  const result = await graph<{ name?: string; username?: string; is_user_follow_business?: boolean }>(igsid, {
    token: account.token,
    host: account.host,
    query: { fields: "name,username,is_user_follow_business" }
  });
  if (!result.ok) return null;
  return {
    name: (result.data.name ?? "").slice(0, 120),
    username: (result.data.username ?? "").slice(0, 120),
    followsBusiness:
      typeof result.data.is_user_follow_business === "boolean" ? result.data.is_user_follow_business : null
  };
}

/* Comments ------------------------------------------------------------------------------------------------------- */

export type RemotePost = { id: string; caption: string; permalink: string; picture: string; at: string };
export type RemoteComment = {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  at: string;
  hidden: boolean;
  parentId: string | null;
};

export async function facebookPosts(account: FacebookAccount): Promise<GraphResult<RemotePost[]>> {
  const result = await graph<{
    data?: { id: string; message?: string; permalink_url?: string; full_picture?: string; created_time?: string }[];
  }>(`${account.pageId}/posts`, {
    token: account.token,
    query: { fields: "id,message,permalink_url,full_picture,created_time", limit: 25 }
  });
  if (!result.ok) return result;
  return {
    ok: true,
    data: (result.data.data ?? []).map((post) => ({
      id: post.id,
      caption: post.message ?? "",
      permalink: post.permalink_url ?? "",
      picture: post.full_picture ?? "",
      at: post.created_time ?? ""
    }))
  };
}

export async function facebookComments(
  account: FacebookAccount,
  postId: string
): Promise<GraphResult<RemoteComment[]>> {
  const result = await graphList<{
    id: string;
    message?: string;
    from?: { id?: string; name?: string };
    created_time?: string;
    is_hidden?: boolean;
    parent?: { id?: string };
  }>(`${postId}/comments`, {
    token: account.token,
    query: { fields: "id,message,from,created_time,is_hidden,parent", filter: "stream", limit: 100 },
    maxPages: 3
  });
  if (!result.ok) return result;
  return {
    ok: true,
    data: result.data.map((comment) => ({
      id: comment.id,
      text: comment.message ?? "",
      authorId: comment.from?.id ?? "",
      authorName: comment.from?.name ?? "",
      at: comment.created_time ?? "",
      hidden: Boolean(comment.is_hidden),
      parentId: comment.parent?.id ?? null
    }))
  };
}

export function replyToFacebookComment(account: FacebookAccount, commentId: string, message: string) {
  return graph<{ id: string }>(`${commentId}/comments`, { token: account.token, json: { message }, sends: true });
}

export function hideFacebookComment(account: FacebookAccount, commentId: string, hidden: boolean) {
  return graph<{ success?: boolean }>(commentId, { token: account.token, json: { is_hidden: hidden } });
}

export function deleteFacebookComment(account: FacebookAccount, commentId: string) {
  return graph<{ success?: boolean }>(commentId, { token: account.token, method: "DELETE" });
}

export async function instagramPosts(account: InstagramAccount): Promise<GraphResult<RemotePost[]>> {
  const result = await graph<{
    data?: {
      id: string;
      caption?: string;
      permalink?: string;
      media_url?: string;
      thumbnail_url?: string;
      media_type?: string;
      timestamp?: string;
    }[];
  }>(`${account.userId}/media`, {
    token: account.token,
    host: account.host,
    query: { fields: "id,caption,permalink,media_url,thumbnail_url,media_type,timestamp", limit: 25 }
  });
  if (!result.ok) return result;
  return {
    ok: true,
    data: (result.data.data ?? []).map((post) => ({
      id: post.id,
      caption: post.caption ?? "",
      permalink: post.permalink ?? "",
      picture: post.media_type === "VIDEO" ? (post.thumbnail_url ?? "") : (post.media_url ?? ""),
      at: post.timestamp ?? ""
    }))
  };
}

export async function instagramComments(
  account: InstagramAccount,
  mediaId: string
): Promise<GraphResult<RemoteComment[]>> {
  const result = await graphList<{
    id: string;
    text?: string;
    username?: string;
    from?: { id?: string; username?: string };
    timestamp?: string;
    hidden?: boolean;
    replies?: { data?: { id: string; text?: string; username?: string; from?: { id?: string }; timestamp?: string }[] };
  }>(`${mediaId}/comments`, {
    token: account.token,
    host: account.host,
    query: { fields: "id,text,username,from,timestamp,hidden,replies{id,text,username,from,timestamp}", limit: 50 },
    maxPages: 3
  });
  if (!result.ok) return result;
  const comments: RemoteComment[] = [];
  for (const comment of result.data) {
    comments.push({
      id: comment.id,
      text: comment.text ?? "",
      authorId: comment.from?.id ?? "",
      authorName: comment.username ?? comment.from?.username ?? "",
      at: comment.timestamp ?? "",
      hidden: Boolean(comment.hidden),
      parentId: null
    });
    for (const reply of comment.replies?.data ?? []) {
      comments.push({
        id: reply.id,
        text: reply.text ?? "",
        authorId: reply.from?.id ?? "",
        authorName: reply.username ?? "",
        at: reply.timestamp ?? "",
        hidden: false,
        parentId: comment.id
      });
    }
  }
  return { ok: true, data: comments };
}

export function replyToInstagramComment(account: InstagramAccount, commentId: string, message: string) {
  return graph<{ id: string }>(`${commentId}/replies`, {
    token: account.token,
    host: account.host,
    json: { message },
    sends: true
  });
}

export function hideInstagramComment(account: InstagramAccount, commentId: string, hidden: boolean) {
  return graph<{ success?: boolean }>(commentId, {
    token: account.token,
    host: account.host,
    method: "POST",
    query: { hide: hidden }
  });
}

export function deleteInstagramComment(account: InstagramAccount, commentId: string) {
  return graph<{ success?: boolean }>(commentId, { token: account.token, host: account.host, method: "DELETE" });
}

/* Publishing ----------------------------------------------------------------------------------------------------- */

/** Text or a link on the Page's feed. */
export function publishFacebookText(account: FacebookAccount, message: string) {
  return graph<{ id: string }>(`${account.pageId}/feed`, { token: account.token, json: { message }, sends: true });
}

/** One photo by its public address. `published: false` makes an unpublished photo for a multi-photo post. */
export function publishFacebookPhoto(account: FacebookAccount, url: string, caption: string, published = true) {
  return graph<{ id: string; post_id?: string }>(`${account.pageId}/photos`, {
    token: account.token,
    json: { url, ...(caption ? { caption } : {}), published },
    sends: true
  });
}

/** Several photos in one post: each uploaded unpublished, then attached to one feed post. */
export async function publishFacebookAlbum(account: FacebookAccount, urls: string[], message: string) {
  const ids: string[] = [];
  for (const url of urls) {
    const photo = await publishFacebookPhoto(account, url, "", false);
    if (!photo.ok) return photo;
    ids.push(photo.data.id);
  }
  return graph<{ id: string }>(`${account.pageId}/feed`, {
    token: account.token,
    json: { message, attached_media: ids.map((media_fbid) => ({ media_fbid })) },
    sends: true
  });
}

export function publishFacebookVideo(account: FacebookAccount, url: string, description: string) {
  return graph<{ id: string }>(`${account.pageId}/videos`, {
    token: account.token,
    json: { file_url: url, description },
    sends: true
  });
}

/** Accounts invited to co-author the post (up to 3 usernames), and the "Paid partnership" label. Not for stories. */
export type Collab = { collaborators?: string[]; paidPartnership?: boolean };

export type ContainerInput =
  | ({ kind: "image"; url: string; caption?: string; carouselItem?: boolean } & Collab)
  | { kind: "video"; url: string; caption?: string; carouselItem?: boolean }
  | ({ kind: "reel"; url: string; caption?: string } & Collab)
  | { kind: "story"; url: string; isVideo: boolean }
  | ({ kind: "carousel"; children: string[]; caption?: string } & Collab);

const collabFields = ({ collaborators, paidPartnership }: Collab) => ({
  ...(collaborators?.length ? { collaborators } : {}),
  ...(paidPartnership ? { is_paid_partnership: true } : {})
});

/** The fields for an Instagram media container (POST /<IG_ID>/media). Pure, so it can be tested. */
export function containerFields(input: ContainerInput): Record<string, string | boolean | string[]> {
  switch (input.kind) {
    case "image":
      return input.carouselItem
        ? { image_url: input.url, is_carousel_item: true }
        : { image_url: input.url, ...(input.caption ? { caption: input.caption } : {}), ...collabFields(input) };
    case "video":
      return input.carouselItem
        ? { video_url: input.url, media_type: "VIDEO", is_carousel_item: true }
        : { video_url: input.url, media_type: "REELS", ...(input.caption ? { caption: input.caption } : {}) };
    case "reel":
      return {
        video_url: input.url,
        media_type: "REELS",
        ...(input.caption ? { caption: input.caption } : {}),
        ...collabFields(input)
      };
    case "story":
      return input.isVideo
        ? { video_url: input.url, media_type: "STORIES" }
        : { image_url: input.url, media_type: "STORIES" };
    case "carousel":
      return {
        media_type: "CAROUSEL",
        children: input.children.join(","),
        ...(input.caption ? { caption: input.caption } : {}),
        ...collabFields(input)
      };
  }
}

export function createInstagramContainer(account: InstagramAccount, input: ContainerInput) {
  return graph<{ id: string }>(`${account.userId}/media`, {
    token: account.token,
    host: account.host,
    json: containerFields(input),
    sends: true
  });
}

/** EXPIRED, ERROR, FINISHED, IN_PROGRESS or PUBLISHED. */
export function instagramContainerStatus(account: InstagramAccount, containerId: string) {
  return graph<{ status_code?: string; status?: string }>(containerId, {
    token: account.token,
    host: account.host,
    query: { fields: "status_code,status" }
  });
}

export function publishInstagramContainer(account: InstagramAccount, containerId: string) {
  return graph<{ id: string }>(`${account.userId}/media_publish`, {
    token: account.token,
    host: account.host,
    json: { creation_id: containerId },
    sends: true
  });
}

export function instagramPermalink(account: InstagramAccount, mediaId: string) {
  return graph<{ permalink?: string }>(mediaId, {
    token: account.token,
    host: account.host,
    query: { fields: "permalink" }
  });
}

/* Brand collabs. All four need Instagram connected with Facebook Login; Meta doesn't offer them with Instagram Login. */

/** How the invited accounts answered. Accounts that don't allow collaborator invites are left out. */
export function mediaCollaborators(account: InstagramAccount, mediaId: string) {
  return graphList<{ id?: string; username?: string; invite_status?: string }>(`${mediaId}/collaborators`, {
    token: account.token,
    host: account.host,
    maxPages: 1
  });
}

/** Other accounts' invites waiting for an answer. Meta allows 300 of these calls a day. */
export function collabInvites(account: InstagramAccount) {
  return graphList<{ media_id: string; media_owner_username?: string; caption?: string; media_url?: string }>(
    `${account.userId}/collaboration_invites`,
    { token: account.token, host: account.host, query: { limit: 25 }, maxPages: 1 }
  );
}

/** Accepts or declines an invite. Meta allows 50 of these calls a day. */
export function answerCollabInvite(account: InstagramAccount, mediaId: string, accept: boolean) {
  return graph<{ success?: boolean }>(`${account.userId}/collaboration_invites`, {
    method: "POST",
    token: account.token,
    host: account.host,
    query: { media_id: mediaId, accept },
    sends: true
  });
}

/** Other accounts' posts this account joined as a collaborator, with their totals. */
export function collabPosts(account: InstagramAccount) {
  return graphList<{
    id: string;
    caption?: string;
    timestamp?: string;
    permalink?: string;
    total_like_count?: number;
    total_comments_count?: number;
  }>(`${account.userId}/collaborative_media`, {
    token: account.token,
    host: account.host,
    query: { fields: "id,caption,media_type,timestamp,permalink,total_like_count,total_comments_count", limit: 10 },
    maxPages: 1
  });
}

/** How many of the 100 API posts per 24 hours are used. */
export function instagramPublishingLimit(account: InstagramAccount) {
  return graph<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
    `${account.userId}/content_publishing_limit`,
    { token: account.token, host: account.host, query: { fields: "quota_usage,config" } }
  );
}

/** Subscribes the connected Page to the app's webhooks (messages and comments). */
export function subscribePage(account: FacebookAccount) {
  return graph<{ success?: boolean }>(`${account.pageId}/subscribed_apps`, {
    token: account.token,
    method: "POST",
    query: { subscribed_fields: "messages,messaging_postbacks,message_echoes,feed" }
  });
}

/** Instagram Login only: subscribes the account itself to the app's webhooks. */
export function subscribeInstagram(account: InstagramAccount) {
  return graph<{ success?: boolean }>("me/subscribed_apps", {
    token: account.token,
    host: "instagram",
    method: "POST",
    query: { subscribed_fields: "comments,messages" }
  });
}
