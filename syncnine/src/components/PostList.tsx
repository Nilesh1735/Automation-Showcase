import { cancelPostAction, deletePostAction, retryPostAction } from "@/app/actions/posts";
import { ActionForm } from "@/components/ActionForm";
import { Empty, Pill, when } from "@/components/ui";
import { atNames } from "@/lib/collabs";
import { httpsLink } from "@/lib/links";
import { type PostKind, postKindNames } from "@/lib/publishing";

export type PostListRow = {
  id: string;
  channel: "instagram" | "facebook";
  kind: PostKind;
  caption: string;
  status: string;
  publish_at: string | null;
  published_at: string | null;
  repeat_weekly: boolean;
  permalink: string;
  error: string;
  media: { path: string; mime: string }[];
  collaborators: string[];
  paid_partnership: boolean;
};

const ghost = "anc-button anc-button-small anc-button-ghost";
export const postStatusNames: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  failed: "Failed",
  cancelled: "Cancelled"
};

/** Posts with what can be done to each: cancel, post now or try again, remove. */
export function PostList({
  rows,
  timeZone,
  empty,
  canEdit
}: {
  rows: PostListRow[];
  timeZone: string;
  empty: string;
  canEdit: boolean;
}) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  const now = new Date();
  return (
    <ul className="anc-rows">
      {rows.map((post) => {
        const image = post.media.find((item) => item.mime.startsWith("image/"));
        return (
          <li key={post.id}>
            <span>
              {image && (
                // biome-ignore lint/performance/noImgElement: a private file behind a short-lived link.
                <img
                  className="anc-post-thumb"
                  src={`/api/media?path=${encodeURIComponent(image.path)}`}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                />
              )}
              <strong>
                {post.channel === "instagram" ? "Instagram" : "Facebook"} {postKindNames[post.kind].toLowerCase()}
              </strong>{" "}
              <Pill tone={post.status === "failed" ? "red" : post.status === "published" ? "ink" : "plain"}>
                {postStatusNames[post.status] ?? post.status}
              </Pill>
              {post.repeat_weekly && <Pill>Weekly</Pill>}
              {post.paid_partnership && <Pill>Paid partnership</Pill>}
              <span className="anc-table-sub">
                {post.status === "published"
                  ? `Published ${when(post.published_at, timeZone, now)}`
                  : post.publish_at
                    ? `${post.status === "scheduled" ? "Goes out" : "Planned for"} ${when(post.publish_at, timeZone, now)}`
                    : "No time set"}
                {post.caption ? `. ${post.caption.slice(0, 120)}` : ""}
              </span>
              {post.collaborators.length > 0 && (
                <span className="anc-table-sub">With {atNames(post.collaborators)}</span>
              )}
              {post.error && <span className="anc-check-fix">{post.error}</span>}
              {httpsLink(post.permalink) && (
                <a className="anc-inline-link" href={httpsLink(post.permalink)} target="_blank" rel="noreferrer">
                  Open on {post.channel === "instagram" ? "Instagram" : "Facebook"}
                </a>
              )}
            </span>
            {canEdit && (
              <span className="anc-row-actions">
                {(post.status === "scheduled" || post.status === "draft") && (
                  <ActionForm
                    action={cancelPostAction}
                    className="anc-row-actions"
                    submit="Cancel"
                    busy="Cancelling..."
                    buttonClass={ghost}
                    confirm="Cancel this post?"
                  >
                    <input type="hidden" name="post" value={post.id} />
                  </ActionForm>
                )}
                {["failed", "cancelled", "draft", "publishing"].includes(post.status) && (
                  <ActionForm
                    action={retryPostAction}
                    className="anc-row-actions"
                    submit={post.status === "draft" ? "Post now" : "Try again now"}
                    busy="Posting..."
                    buttonClass={ghost}
                  >
                    <input type="hidden" name="post" value={post.id} />
                  </ActionForm>
                )}
                {["failed", "cancelled", "draft"].includes(post.status) && (
                  <ActionForm
                    action={deletePostAction}
                    className="anc-row-actions"
                    submit="Remove"
                    busy="Removing..."
                    buttonClass={ghost}
                    confirm="Remove this post from SyncNine?"
                  >
                    <input type="hidden" name="post" value={post.id} />
                  </ActionForm>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
