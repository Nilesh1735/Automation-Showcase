"use client";

import { type FormEvent, type Ref, useState } from "react";
import { Feedback, inboxView, Pill, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import {
  channelNames,
  contactName,
  deleteComment,
  type PostChannel,
  type PostComment,
  postTypeNames,
  replyToComment,
  toggleCommentHidden
} from "@/lib/samples/social";

const heads: Record<PostChannel, string> = {
  instagram: "Reply to comments on your Instagram posts, in public or in a private message, and hide the ones you don't want shown.",
  facebook: "Reply to comments on your Facebook Page posts, in public or in a private message, and hide or delete the rest."
};

function CommentItem({
  channel,
  postId,
  comment,
  data,
  act,
  go
}: Pick<ViewProps, "data" | "go"> & {
  channel: PostChannel;
  postId: string;
  comment: PostComment;
  act: ReturnType<typeof useAct>["act"];
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const name = contactName(data, comment.contactId);
  const send = (isPrivate: boolean) => {
    const result = act((current) => replyToComment(current, postId, comment.id, text, isPrivate, new Date()));
    if (!result?.error) {
      setText("");
      setOpen(false);
    }
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(false);
  };

  return (
    <li className="anc-comment">
      <div className="anc-inbox-row">
        <strong>{name}</strong>
        <span className="anc-inbox-time">{when(comment.at)}</span>
      </div>
      <p>{comment.text}</p>
      {comment.hidden && (
        <span className="anc-lead-tags">
          <Pill>Hidden from others</Pill>
        </span>
      )}
      {comment.replies.length > 0 && (
        <ul className="anc-comment-replies" aria-label={`Replies to ${name}`}>
          {comment.replies.map((reply) => (
            <li key={reply.id}>
              <strong>{reply.private ? "Private reply" : "Your reply"}</strong>
              {reply.auto ? " (auto-reply)" : ""}: {reply.text}
            </li>
          ))}
        </ul>
      )}
      <div className="anc-row-actions">
        <button type="button" className="anc-button anc-button-small anc-button-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          Reply<span className="visually-hidden"> to {name}</span>
        </button>
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => act((current) => toggleCommentHidden(current, postId, comment.id, new Date()))}
        >
          {comment.hidden ? "Show" : "Hide"}
          <span className="visually-hidden"> {name}&apos;s comment</span>
        </button>
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => act((current) => deleteComment(current, postId, comment.id, new Date()))}
        >
          Delete<span className="visually-hidden"> {name}&apos;s comment</span>
        </button>
      </div>
      {open && (
        <form className="anc-fields anc-comment-form" onSubmit={onSubmit}>
          <label htmlFor={`reply-${comment.id}`}>Your reply to {name}</label>
          <input id={`reply-${comment.id}`} value={text} onChange={(event) => setText(event.target.value)} maxLength={400} required />
          <div className="anc-form-actions">
            <button type="submit" className="anc-button anc-button-small">
              Reply in public
            </button>
            <button
              type="button"
              className="anc-button anc-button-small anc-button-ghost"
              onClick={() => send(true)}
              disabled={!text.trim()}
            >
              Reply privately
            </button>
            <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go(inboxView[channel])}>
              Open messages
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Comments on one account's published posts: pick a post, then reply, hide or delete. */
export function Comments({
  channel,
  data,
  update,
  go,
  headingRef
}: ViewProps & { channel: PostChannel; headingRef: Ref<HTMLHeadingElement> }) {
  const posts = data.posts.filter((post) => post.channel === channel && post.status === "published");
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const { act, feedback } = useAct(update);
  const post = posts.find((item) => item.id === postId) ?? posts[0] ?? null;

  return (
    <div className="anc-social-view">
      <ViewHead headingRef={headingRef} title="Comments" text={heads[channel]} />
      {posts.length === 0 ? (
        <p className="anc-sample-empty">No published posts yet. Comments show here once a post is live.</p>
      ) : (
        <ul className="anc-post-grid" aria-label={`Published ${channelNames[channel]} posts`}>
          {posts.map((item) => {
            const hidden = item.comments.filter((comment) => comment.hidden).length;
            return (
              <li key={item.id}>
                <button type="button" className="anc-post-card" aria-pressed={item.id === post?.id} onClick={() => setPostId(item.id)}>
                  <span className="anc-inbox-row">
                    <Pill>{postTypeNames[item.type]}</Pill>
                    <span className="anc-inbox-time">{when(item.at)}</span>
                  </span>
                  <strong>{item.caption}</strong>
                  <span className="anc-inbox-preview">
                    {item.comments.length} {item.comments.length === 1 ? "comment" : "comments"}
                    {hidden ? `, ${hidden} hidden` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Feedback feedback={feedback} />
      {post && (
        <section className="anc-sample" aria-labelledby={`comments-${post.id}`}>
          <h3 id={`comments-${post.id}`}>Comments on &quot;{post.caption}&quot;</h3>
          {post.comments.length === 0 ? (
            <p className="anc-sample-empty">No comments on this post yet.</p>
          ) : (
            <ul className="anc-comments">
              {post.comments.map((comment) => (
                <CommentItem key={comment.id} channel={channel} postId={post.id} comment={comment} data={data} act={act} go={go} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
