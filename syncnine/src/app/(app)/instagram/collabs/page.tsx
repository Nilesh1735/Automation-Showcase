import type { Metadata } from "next";
import { answerInviteAction } from "@/app/actions/collabs";
import { createPostAction } from "@/app/actions/posts";
import { ActionForm } from "@/components/ActionForm";
import { PostForm } from "@/components/PostForm";
import type { PostListRow } from "@/components/PostList";
import { Empty, MoreLink, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { listSteps, mustAnswer } from "@/lib/answers";
import { atNames, collabNeedsPage, inviteAnswers } from "@/lib/collabs";
import { instagramAccount } from "@/lib/connections";
import { utcToZonedInput } from "@/lib/domain";
import { httpsLink } from "@/lib/links";
import { explainGraphError } from "@/lib/meta/graph";
import { collabInvites, collabPosts, mediaCollaborators } from "@/lib/meta/social";
import { collabPostColumns } from "@/lib/posts-query";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Brand collabs" };

const ghost = "anc-button anc-button-small anc-button-ghost";
/** Each one is a call to Meta when the page opens. */
const answersShown = 8;

type CollabRow = PostListRow & { meta_id: string | null };

// No LiveRefresh here: Meta allows 300 reads of the invites a day, and a page checking every 30 seconds would use them up.
export default async function Page(props: PageProps<"/instagram/collabs">) {
  await requireAdmin();
  const steps = listSteps(param((await props.searchParams).more), 10);
  const [settings, account, supabase] = await Promise.all([getSettings(), instagramAccount(), staffClient()]);
  const ready = account?.login === "facebook" ? account : null;
  const { data, error } = await supabase
    .from("posts")
    .select(collabPostColumns)
    .neq("collaborators", "{}")
    .in("status", ["draft", "scheduled", "publishing", "published", "failed"])
    .order("created_at", { ascending: false })
    .limit(steps * 20);
  mustAnswer({ error });
  const sent = (data ?? []) as unknown as CollabRow[];
  const live = sent.filter((post) => post.status === "published" && post.meta_id).slice(0, answersShown);
  const [invites, joined, answers] = await Promise.all([
    ready ? collabInvites(ready) : null,
    ready ? collabPosts(ready) : null,
    ready ? Promise.all(live.map((post) => mediaCollaborators(ready, post.meta_id ?? ""))) : []
  ]);
  const answerFor = new Map(live.map((post, index) => [post.id, answers[index]]));
  const now = new Date();
  const nextHour = new Date(now.getTime() + 60 * 60_000);
  nextHour.setUTCMinutes(0, 0, 0);

  return (
    <div className="anc-social-view">
      <ViewHead
        title="Brand collabs"
        text="Post together with another Instagram account, and answer the accounts that invite you."
      />
      {!account ? (
        <Notice href="/instagram/settings" link="Connect it">
          Instagram isn&apos;t connected.
        </Notice>
      ) : (
        !ready && (
          <Notice href="/instagram/settings" link="Open the settings">
            {collabNeedsPage}
          </Notice>
        )
      )}
      <section className="anc-box" aria-labelledby="collab-invites">
        <h2 id="collab-invites">Invites to you</h2>
        {!ready ? (
          <Empty>Invites show here once Instagram is connected through your Page.</Empty>
        ) : invites && !invites.ok ? (
          <Empty>The invites couldn&apos;t be read. {explainGraphError(invites.error)}</Empty>
        ) : !invites?.data.length ? (
          <Empty>No invites waiting.</Empty>
        ) : (
          <ul className="anc-rows">
            {invites.data.map((invite) => (
              <li key={invite.media_id}>
                <span>
                  {/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(httpsLink(invite.media_url)) && (
                    // biome-ignore lint/performance/noImgElement: Meta's own short-lived picture link.
                    <img
                      className="anc-post-thumb"
                      src={httpsLink(invite.media_url)}
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                    />
                  )}
                  <strong>@{invite.media_owner_username ?? "unknown"}</strong> invited you to a post
                  {invite.caption && <span className="anc-table-sub">{invite.caption.slice(0, 200)}</span>}
                </span>
                <ActionForm
                  action={answerInviteAction}
                  className="anc-row-actions"
                  label={`Answer @${invite.media_owner_username ?? "unknown"}`}
                >
                  <input type="hidden" name="media" value={invite.media_id} />
                  <button type="submit" name="answer" value="accept" className="anc-button anc-button-small">
                    Accept
                  </button>
                  <button type="submit" name="answer" value="decline" className={ghost}>
                    Decline
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="collab-new">
          <h2 id="collab-new">New collab post</h2>
          <p className="anc-field-help">
            The post goes on your profile straight away. It shows on theirs too once they accept the invite.
          </p>
          <ActionForm action={createPostAction} submit="Save" busy="Working..." resetOnDone>
            <PostForm
              fixed="instagram"
              collab
              connected={{ instagram: Boolean(account), facebook: false }}
              defaultTime={utcToZonedInput(nextHour, settings.time_zone)}
            />
          </ActionForm>
        </section>
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="collab-sent">
            <h2 id="collab-sent">Invites you sent</h2>
            {sent.length === 0 ? (
              <Empty>No collab posts yet.</Empty>
            ) : (
              <ul className="anc-rows">
                {sent.map((post) => {
                  const answer = answerFor.get(post.id);
                  const states = answer?.ok ? inviteAnswers(post.collaborators, answer.data) : null;
                  return (
                    <li key={post.id}>
                      <span>
                        <strong>{atNames(post.collaborators)}</strong>{" "}
                        {post.paid_partnership && <Pill>Paid partnership</Pill>}
                        <span className="anc-table-sub">
                          {post.status === "published"
                            ? `Published ${when(post.published_at, settings.time_zone, now)}`
                            : post.status === "scheduled"
                              ? `Goes out ${when(post.publish_at, settings.time_zone, now)}, with the invite`
                              : post.status === "failed"
                                ? "Failed, so no invite was sent"
                                : post.status === "draft"
                                  ? "Draft, no invite sent yet"
                                  : "Publishing"}
                          {post.caption ? `. ${post.caption.slice(0, 80)}` : ""}
                        </span>
                        {states?.map(({ name, state }) => (
                          <span key={name} className="anc-table-sub">
                            @{name}:{" "}
                            {state === "accepted"
                              ? "accepted"
                              : state === "pending"
                                ? "waiting for an answer"
                                : "not listed by Instagram. They may have declined, or don't allow collab invites"}
                          </span>
                        ))}
                        {answer && !answer.ok && (
                          <span className="anc-check-fix">
                            The answers couldn&apos;t be read. {explainGraphError(answer.error)}
                          </span>
                        )}
                        {post.error && <span className="anc-check-fix">{post.error}</span>}
                        {httpsLink(post.permalink) && (
                          <a
                            className="anc-inline-link"
                            href={httpsLink(post.permalink)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open on Instagram
                          </a>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {sent.length >= steps * 20 && steps < 10 && (
              <MoreLink href={`/instagram/collabs?more=${steps + 1}`}>Show older invites</MoreLink>
            )}
          </section>
          <section className="anc-box" aria-labelledby="collab-joined">
            <h2 id="collab-joined">Posts you joined</h2>
            {joined && !joined.ok ? (
              <Empty>These couldn&apos;t be read. {explainGraphError(joined.error)}</Empty>
            ) : !joined?.data.length ? (
              <Empty>None yet.</Empty>
            ) : (
              <ul className="anc-rows">
                {joined.data.map((post) => (
                  <li key={post.id}>
                    <span>
                      <strong>{post.caption?.slice(0, 80) || "No caption"}</strong>
                      <span className="anc-table-sub">
                        {when(post.timestamp, settings.time_zone, now)}. {post.total_like_count ?? 0} likes,{" "}
                        {post.total_comments_count ?? 0} comments
                      </span>
                      {httpsLink(post.permalink) && (
                        <a
                          className="anc-inline-link"
                          href={httpsLink(post.permalink)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open on Instagram
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
