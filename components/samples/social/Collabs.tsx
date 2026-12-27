"use client";

import type { Ref } from "react";
import { Composer } from "@/components/samples/social/Posting";
import { Feedback, Pill, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import { answerInvite, collaboratorAnswers } from "@/lib/samples/social";
import { atNames, collabAnswers } from "@/lib/samples/social-collabs";

const ghost = "anc-button anc-button-small anc-button-ghost";

/** Brand collabs on Instagram: invites to answer, a new collab post, and how invited accounts answered. */
export function Collabs({ data, update, go, headingRef }: ViewProps & { headingRef: Ref<HTMLHeadingElement> }) {
  const { act, feedback } = useAct(update);
  const invites = data.collabInvites.filter((invite) => invite.answer === "waiting");
  const joined = data.collabInvites.filter((invite) => invite.answer === "accepted");
  const sent = data.posts.filter((post) => post.collaborators?.length);

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Brand collabs"
        text="Post together with another Instagram account, and answer the accounts that invite you, without opening Instagram."
      />
      {!data.accounts.instagram.connected && (
        <div className="anc-howto">
          <p>Instagram isn&apos;t connected, so collabs can&apos;t go out.</p>
          <button type="button" className={ghost} onClick={() => go("ig-settings")}>
            Open the settings
          </button>
        </div>
      )}
      <section className="anc-sample" aria-labelledby="collab-invites">
        <h3 id="collab-invites">Invites to you</h3>
        {invites.length === 0 ? (
          <p className="anc-sample-empty">No invites waiting.</p>
        ) : (
          <ul className="anc-rows">
            {invites.map((invite) => (
              <li key={invite.id}>
                <div>
                  <strong>@{invite.username} invited you to a post</strong>
                  <span>{invite.caption}</span>
                  <span>{when(invite.at)}</span>
                </div>
                <span className="anc-row-actions">
                  <button
                    type="button"
                    className="anc-button anc-button-small"
                    onClick={() => act((current) => answerInvite(current, invite.id, true, new Date()))}
                  >
                    Accept<span className="visually-hidden"> @{invite.username}</span>
                  </button>
                  <button
                    type="button"
                    className={ghost}
                    onClick={() => act((current) => answerInvite(current, invite.id, false, new Date()))}
                  >
                    Decline<span className="visually-hidden"> @{invite.username}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Feedback feedback={feedback} />
      </section>
      <Composer data={data} update={update} go={go} only="instagram" collab />
      <section className="anc-sample" aria-labelledby="collab-sent">
        <h3 id="collab-sent">Invites you sent</h3>
        <p className="anc-field-help">The post is on your profile straight away. It shows on theirs too once they accept.</p>
        {sent.length === 0 ? (
          <p className="anc-sample-empty">No collab posts yet.</p>
        ) : (
          <ul className="anc-rows">
            {sent.map((post) => (
              <li key={post.id}>
                <div>
                  <strong>{post.caption}</strong>
                  <span>
                    With {atNames((post.collaborators ?? []).map((item) => item.username))}.{" "}
                    {post.status === "published"
                      ? `Posted ${when(post.at)}`
                      : post.status === "scheduled"
                        ? `Goes out ${when(post.at)}, with the invites`
                        : "Not posted, so no invites sent yet"}
                  </span>
                  {post.status === "published" &&
                    post.collaborators?.map((item) => (
                      <span key={item.username}>
                        @{item.username}: {collabAnswers[item.answer]}
                      </span>
                    ))}
                </div>
                {post.paidPartnership && <Pill>Paid partnership</Pill>}
                {post.status === "published" &&
                  post.collaborators
                    ?.filter((item) => item.answer === "waiting")
                    .map((item) => (
                      <span key={item.username} className="anc-row-actions">
                        <button
                          type="button"
                          className={ghost}
                          onClick={() => update((current) => collaboratorAnswers(current, post.id, item.username, true, new Date()))}
                        >
                          Accept as @{item.username}
                        </button>
                      </span>
                    ))}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="anc-sample" aria-labelledby="collab-joined">
        <h3 id="collab-joined">Posts you joined</h3>
        {joined.length === 0 ? (
          <p className="anc-sample-empty">None yet.</p>
        ) : (
          <ul className="anc-rows">
            {joined.map((invite) => (
              <li key={invite.id}>
                <div>
                  <strong>{invite.caption}</strong>
                  <span>
                    By @{invite.username}, {when(invite.at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
