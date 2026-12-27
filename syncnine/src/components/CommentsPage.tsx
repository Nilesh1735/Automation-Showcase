import Link from "next/link";
import { commentReplyAction, deleteCommentAction, hideCommentAction, privateReplyAction } from "@/app/actions/comments";
import { ActionForm } from "@/components/ActionForm";
import { LiveRefresh } from "@/components/LiveRefresh";
import { Empty, MoreLink, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { listSteps } from "@/lib/answers";
import { facebookAccount, instagramAccount } from "@/lib/connections";
import { httpsLink } from "@/lib/links";
import { explainGraphError } from "@/lib/meta/graph";
import {
  facebookComments,
  facebookPosts,
  instagramComments,
  instagramPosts,
  type RemoteComment,
  type RemotePost
} from "@/lib/meta/social";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

type Social = "facebook" | "instagram";
const ghost = "anc-button anc-button-small anc-button-ghost";
const sevenDays = 7 * 24 * 60 * 60_000;

async function load(channel: Social, postId: string) {
  if (channel === "facebook") {
    const account = await facebookAccount();
    if (!account) return null;
    const posts = await facebookPosts(account);
    const chosen = posts.ok ? (posts.data.find((post) => post.id === postId) ?? posts.data[0]) : undefined;
    const comments = chosen ? await facebookComments(account, chosen.id) : null;
    return { posts, chosen, comments, businessId: account.pageId };
  }
  const account = await instagramAccount();
  if (!account) return null;
  const posts = await instagramPosts(account);
  const chosen = posts.ok ? (posts.data.find((post) => post.id === postId) ?? posts.data[0]) : undefined;
  const comments = chosen ? await instagramComments(account, chosen.id) : null;
  return { posts, chosen, comments, businessId: account.userId, username: account.username };
}

/** Comments on the account's recent posts: reply publicly, reply privately, hide or delete. */
export async function CommentsPage({
  channel,
  searchParams
}: {
  channel: Social;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  const query = await searchParams;
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const data = await load(channel, param(query.post));
  const path = `/${channel}/comments`;
  const now = new Date();
  const name = channel === "facebook" ? "Facebook" : "Instagram";
  const steps = listSteps(param(query.more), 10);
  const { data: recent } = await supabase
    .from("comments")
    .select("meta_id, post_meta_id, author_name, body, created_at, hidden, private_replied")
    .eq("channel", channel)
    .eq("from_business", false)
    .order("created_at", { ascending: false })
    .limit(steps * 15);
  const { data: localRows } = data?.chosen
    ? await supabase.from("comments").select("meta_id, private_replied").eq("post_meta_id", data.chosen.id)
    : { data: [] };
  const privateDone = new Set((localRows ?? []).filter((row) => row.private_replied).map((row) => row.meta_id));

  if (!data) {
    return (
      <div className="anc-social-view">
        <ViewHead title="Comments" text={`Comments on your ${name} posts.`} />
        <Notice href={`/${channel}/settings`} link={staff.role !== "agent" ? "Connect it" : undefined}>
          {name} isn&apos;t connected.
        </Notice>
      </div>
    );
  }
  const posts: RemotePost[] = data.posts.ok ? data.posts.data : [];
  const comments: RemoteComment[] = data.comments?.ok ? data.comments.data : [];
  const top = comments.filter((comment) => !comment.parentId);
  const repliesTo = (id: string) => comments.filter((comment) => comment.parentId === id);
  const mine = (comment: RemoteComment) =>
    comment.authorId === data.businessId ||
    (channel === "instagram" && "username" in data && comment.authorName === data.username);

  return (
    <div className="anc-social-view">
      <LiveRefresh scope="comments" />
      <ViewHead title="Comments" text={`Comments on your latest ${name} posts. Rules can answer them by themselves.`} />
      {!data.posts.ok && <Notice>{`Posts couldn't be loaded: ${explainGraphError(data.posts.error)}`}</Notice>}
      {(recent ?? []).length > 0 && (
        <section className="anc-box" aria-labelledby="comments-new">
          <h2 id="comments-new">Latest comments</h2>
          <ol className="anc-rows anc-activity">
            {(recent ?? []).map((row) => (
              <li key={row.meta_id}>
                <time dateTime={row.created_at}>{when(row.created_at, settings.time_zone, now)}</time>
                <span>
                  <Link className="anc-inline-link" href={`${path}?post=${encodeURIComponent(row.post_meta_id)}`}>
                    {row.author_name || "Someone"}
                  </Link>
                  : {row.body} {row.hidden && <Pill>Hidden</Pill>}{" "}
                  {row.private_replied && <Pill>Private reply sent</Pill>}
                </span>
              </li>
            ))}
          </ol>
          {(recent ?? []).length >= steps * 15 && steps < 10 && (
            <MoreLink
              href={`${path}?${new URLSearchParams({ ...(param(query.post) ? { post: param(query.post) } : {}), more: String(steps + 1) })}`}
            >
              Show older comments
            </MoreLink>
          )}
        </section>
      )}
      <div className="anc-inbox">
        <div className="anc-social-list">
          {posts.length === 0 ? (
            <Empty>No posts yet.</Empty>
          ) : (
            <ul className="anc-inbox-list" aria-label={`${name} posts`}>
              {posts.map((post) => (
                <li key={post.id}>
                  <Link
                    href={`${path}?post=${encodeURIComponent(post.id)}`}
                    aria-current={post.id === data.chosen?.id ? "true" : undefined}
                    scroll={false}
                  >
                    <span className="anc-inbox-row">
                      <strong>{post.caption.slice(0, 60) || "No caption"}</strong>
                      <span className="anc-inbox-time">{when(post.at, settings.time_zone, now)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        {data.chosen && (
          <div className="anc-sample">
            <div className="anc-social-head">
              <div>
                <h2>{data.chosen.caption.slice(0, 80) || "Post"}</h2>
                {httpsLink(data.chosen.permalink) && (
                  <a
                    className="anc-inline-link"
                    href={httpsLink(data.chosen.permalink)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open the post on {name}
                  </a>
                )}
              </div>
            </div>
            {data.comments && !data.comments.ok && (
              <Notice>{`Comments couldn't be loaded: ${explainGraphError(data.comments.error)}`}</Notice>
            )}
            {top.length === 0 ? (
              <Empty>No comments on this post.</Empty>
            ) : (
              <ol className="anc-comments">
                {top.map((comment) => {
                  const fresh = now.getTime() - new Date(comment.at).getTime() < sevenDays;
                  const own = mine(comment);
                  return (
                    <li key={comment.id} className="anc-comment">
                      <p>
                        <strong>{comment.authorName || "Someone"}</strong>{" "}
                        <span className="anc-table-sub">{when(comment.at, settings.time_zone, now)}</span>{" "}
                        {comment.hidden && <Pill>Hidden</Pill>}
                      </p>
                      <p>{comment.text}</p>
                      {repliesTo(comment.id).length > 0 && (
                        <ul className="anc-comment-replies">
                          {repliesTo(comment.id).map((reply) => (
                            <li key={reply.id}>
                              <strong>{reply.authorName || name}</strong>: {reply.text}
                            </li>
                          ))}
                        </ul>
                      )}
                      {!own && (
                        <>
                          <ActionForm
                            action={commentReplyAction}
                            className="anc-chat-form"
                            resetOnDone
                            label={`Reply to ${comment.authorName}`}
                          >
                            <input type="hidden" name="channel" value={channel} />
                            <input type="hidden" name="comment" value={comment.id} />
                            <input type="hidden" name="post" value={data.chosen?.id ?? ""} />
                            <label className="visually-hidden" htmlFor={`reply-${comment.id}`}>
                              Public reply to {comment.authorName}
                            </label>
                            <input
                              id={`reply-${comment.id}`}
                              name="text"
                              placeholder="Reply publicly"
                              maxLength={2000}
                              autoComplete="off"
                            />
                            <button type="submit" className="anc-button anc-button-small">
                              Reply
                            </button>
                          </ActionForm>
                          {fresh && !privateDone.has(comment.id) && (
                            <details className="anc-customer-test">
                              <summary>Reply privately</summary>
                              <ActionForm action={privateReplyAction} className="anc-chat-form" resetOnDone>
                                <input type="hidden" name="channel" value={channel} />
                                <input type="hidden" name="comment" value={comment.id} />
                                <input type="hidden" name="post" value={data.chosen?.id ?? ""} />
                                <input type="hidden" name="author_id" value={comment.authorId} />
                                <input type="hidden" name="author_name" value={comment.authorName} />
                                <label className="visually-hidden" htmlFor={`private-${comment.id}`}>
                                  Private reply to {comment.authorName}
                                </label>
                                <input
                                  id={`private-${comment.id}`}
                                  name="text"
                                  placeholder="Message them directly"
                                  maxLength={1000}
                                  autoComplete="off"
                                />
                                <button type="submit" className="anc-button anc-button-small anc-button-ghost">
                                  Send
                                </button>
                              </ActionForm>
                            </details>
                          )}
                          <span className="anc-row-actions">
                            <ActionForm
                              action={hideCommentAction}
                              className="anc-row-actions"
                              submit={comment.hidden ? "Show" : "Hide"}
                              busy="Saving..."
                              buttonClass={ghost}
                            >
                              <input type="hidden" name="channel" value={channel} />
                              <input type="hidden" name="comment" value={comment.id} />
                              <input type="hidden" name="hidden" value={comment.hidden ? "false" : "true"} />
                            </ActionForm>
                            <ActionForm
                              action={deleteCommentAction}
                              className="anc-row-actions"
                              submit="Delete"
                              busy="Deleting..."
                              buttonClass={ghost}
                              confirm="Delete this comment? It can't be brought back."
                            >
                              <input type="hidden" name="channel" value={channel} />
                              <input type="hidden" name="comment" value={comment.id} />
                            </ActionForm>
                          </span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
