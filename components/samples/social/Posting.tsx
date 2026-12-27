"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { type FormEvent, type Ref, useState } from "react";
import { Feedback, Filters, inAnHour, Pill, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import { dateString } from "@/lib/samples/common";
import {
  canCollab,
  channelNames,
  createPosts,
  deletePost,
  monthGrid,
  type Post,
  type PostChannel,
  type PostType,
  postChannels,
  postProblem,
  postsOn,
  postTypeNames,
  publishPost
} from "@/lib/samples/social";
import { atNames, mostCollaborators } from "@/lib/samples/social-collabs";

type HeadProps = ViewProps & { headingRef: Ref<HTMLHeadingElement> };

const statusPill: Record<Post["status"], { text: string; tone: "plain" | "ink" | "red" }> = {
  published: { text: "Posted", tone: "ink" },
  scheduled: { text: "Scheduled", tone: "plain" },
  draft: { text: "Draft", tone: "plain" },
  failed: { text: "Failed", tone: "red" }
};
const settingsView = { instagram: "ig-settings", facebook: "fb-settings" } as const;

/**
 * The form for a new post: to Instagram only (Content), to any connected accounts at once (Cross-post), or a brand
 * collab, which needs at least one account to invite.
 */
export function Composer({
  data,
  update,
  go,
  only,
  collab = false,
  onPosted
}: ViewProps & { only?: PostChannel; collab?: boolean; onPosted?: () => void }) {
  const instagramTypes: PostType[] = ["photo", "video", "reel", "story", "carousel"];
  const types: PostType[] = only === "instagram" ? instagramTypes : ["text", "photo", "video", "carousel"];
  const [type, setType] = useState<PostType>(types[0] ?? "photo");
  const [caption, setCaption] = useState("");
  const [names, setNames] = useState("");
  const [paid, setPaid] = useState(false);
  const [targets, setTargets] = useState<PostChannel[]>(only ? [only] : postChannels.filter((channel) => data.accounts[channel].connected));
  const [later, setLater] = useState(false);
  const [sendAt, setSendAt] = useState(inAnHour);
  const { act, feedback } = useAct(update);
  const id = only ?? "cross";
  const chosen = only ? [only] : targets;
  const canInvite = canCollab(type) && chosen.includes("instagram");

  const submit = (draft: boolean) => {
    const result = act((current) =>
      createPosts(
        current,
        {
          caption,
          type,
          targets: chosen,
          sendAt: later ? sendAt : null,
          draft,
          collaborators: canInvite ? names : "",
          paidPartnership: paid
        },
        new Date()
      )
    );
    if (result?.note && !result.error) {
      setCaption("");
      setNames("");
      setPaid(false);
      onPosted?.();
    }
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit(false);
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby={`composer-${id}`}>
      <h3 id={`composer-${id}`}>{collab ? "New collab post" : "New post"}</h3>
      <fieldset className="anc-choice">
        <legend>Type</legend>
        {types
          .filter((item) => !collab || canCollab(item))
          .map((item) => (
            <label key={item}>
              <input type="radio" name={`post-type-${id}`} checked={type === item} onChange={() => setType(item)} />
              {postTypeNames[item]}
            </label>
          ))}
      </fieldset>
      {type !== "text" && <p className="anc-field-help">This sample keeps the text only. A real build uploads your photos and videos.</p>}
      <label htmlFor={`caption-${id}`}>Caption</label>
      <textarea
        id={`caption-${id}`}
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
        rows={3}
        maxLength={600}
        required
      />
      {canInvite && (
        <>
          <label htmlFor={`collab-${id}`}>Invite collaborators{collab ? "" : " (optional)"}</label>
          <input
            id={`collab-${id}`}
            value={names}
            onChange={(event) => setNames(event.target.value)}
            placeholder="@brand, @partner"
            required={collab}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={`collab-help-${id}`}
          />
          <p className="anc-field-help" id={`collab-help-${id}`}>
            Up to {mostCollaborators} Instagram usernames. The post shows on their profiles too once they accept.
          </p>
          {(collab || names.trim()) && (
            <label className="anc-check">
              <input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)} />
              Label it a paid partnership
            </label>
          )}
        </>
      )}
      {!only && (
        <fieldset className="anc-targets">
          <legend>Post to</legend>
          {postChannels.map((channel) => {
            const problem = postProblem(data, channel, type);
            return (
              <div key={channel}>
                <label className="anc-check">
                  <input
                    type="checkbox"
                    checked={targets.includes(channel)}
                    onChange={(event) =>
                      setTargets((current) => (event.target.checked ? [...current, channel] : current.filter((item) => item !== channel)))
                    }
                    aria-describedby={problem ? `target-problem-${channel}` : undefined}
                  />
                  {channelNames[channel]}: {data.accounts[channel].label}
                </label>
                {problem && (
                  <p className="anc-field-help anc-target-problem" id={`target-problem-${channel}`}>
                    Won&apos;t post: {problem}
                    {/connected|permission/.test(problem) && (
                      <>
                        {" "}
                        <button type="button" className="anc-inline-button" onClick={() => go(settingsView[channel])}>
                          Fix it in {channelNames[channel]} settings
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {only && postProblem(data, only, type) && <p className="anc-field-help">Won&apos;t post: {postProblem(data, only, type)}</p>}
      <label className="anc-check">
        <input type="checkbox" checked={later} onChange={(event) => setLater(event.target.checked)} />
        Schedule for later
      </label>
      {later && (
        <>
          <label htmlFor={`send-at-${id}`}>Post at</label>
          <input id={`send-at-${id}`} type="datetime-local" value={sendAt} onChange={(event) => setSendAt(event.target.value)} required />
        </>
      )}
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small" disabled={chosen.length === 0}>
          {later ? "Schedule" : "Post now"}
          {!only && chosen.length > 0 ? ` to ${chosen.length} ${chosen.length === 1 ? "account" : "accounts"}` : ""}
        </button>
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => submit(true)}
          disabled={chosen.length === 0}
        >
          Save as draft
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

function PostList({ posts, update, label }: Pick<ViewProps, "update"> & { posts: Post[]; label: string }) {
  const { act, feedback } = useAct(update);
  if (posts.length === 0) return <p className="anc-sample-empty">Nothing here yet.</p>;
  return (
    <>
      <ul className="anc-rows" aria-label={label}>
        {posts.map((post) => (
          <li key={post.id}>
            <div>
              <strong>{post.caption}</strong>
              <span>
                {channelNames[post.channel]}, {postTypeNames[post.type].toLowerCase()}, {post.status === "scheduled" ? "due " : ""}
                {when(post.at)}
                {post.status === "failed" && post.reason ? `. ${post.reason}` : ""}
                {post.collaborators?.length ? `. With ${atNames(post.collaborators.map((item) => item.username))}` : ""}
              </span>
            </div>
            <Pill tone={statusPill[post.status].tone}>{statusPill[post.status].text}</Pill>
            {post.status !== "published" && (
              <span className="anc-row-actions">
                <button
                  type="button"
                  className="anc-button anc-button-small anc-button-ghost"
                  onClick={() => act((current) => publishPost(current, post.id, new Date()))}
                >
                  {post.status === "failed" ? "Try again" : "Post now"}
                  <span className="visually-hidden"> ({post.caption.slice(0, 30)})</span>
                </button>
                <button
                  type="button"
                  className="anc-button anc-button-small anc-button-ghost"
                  onClick={() => update((current) => deletePost(current, post.id, new Date()))}
                >
                  Delete<span className="visually-hidden"> ({post.caption.slice(0, 30)})</span>
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <Feedback feedback={feedback} />
    </>
  );
}

export function InstagramContent({ data, update, go, headingRef }: HeadProps) {
  const posts = data.posts.filter((post) => post.channel === "instagram");
  const invites = data.collabInvites.filter((invite) => invite.answer === "waiting").length;
  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Content"
        text="Write, schedule and post to Instagram: photos, videos, reels, stories and carousels."
        actions={
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go("ig-collabs")}>
            Brand collabs{invites > 0 ? ` (${invites} waiting)` : ""}
          </button>
        }
      />
      <Composer data={data} update={update} go={go} only="instagram" />
      <section className="anc-sample" aria-labelledby="ig-live">
        <h3 id="ig-live">Live on Instagram</h3>
        <PostList update={update} label="Posted" posts={posts.filter((post) => post.status === "published")} />
      </section>
      <section className="anc-sample" aria-labelledby="ig-queue">
        <h3 id="ig-queue">Drafts, scheduled and failed</h3>
        <PostList update={update} label="Not posted yet" posts={posts.filter((post) => post.status !== "published")} />
      </section>
    </div>
  );
}

export function CrossPost({ data, update, go, headingRef }: HeadProps) {
  const [posted, setPosted] = useState(false);
  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Cross-post"
        text="Write once and post to Instagram and Facebook together, now or at a set time."
        actions={
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go("calendar")}>
            Open the content calendar
          </button>
        }
      />
      <Composer data={data} update={update} go={go} onPosted={() => setPosted(true)} />
      {posted && (
        <div className="anc-howto">
          <p>Your post is on the content calendar too.</p>
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go("calendar")}>
            See the calendar
          </button>
        </div>
      )}
      <div className="anc-howto">
        <p>
          <strong>What goes where.</strong> Instagram needs a photo or video, so text-only posts go to Facebook alone. Reels and stories are
          made on the Content page for Instagram.
        </p>
      </div>
    </div>
  );
}

const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const shortName: Record<PostChannel, string> = { instagram: "IG", facebook: "FB" };

function longDate(date: string) {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
}

export function ContentCalendar({ data, update, go, headingRef }: HeadProps) {
  const today = dateString(new Date());
  const [view, setView] = useState<"calendar" | "history">("calendar");
  const [shown, setShown] = useState(() => ({ year: new Date().getFullYear(), month: new Date().getMonth() }));
  const [selected, setSelected] = useState(today);
  const { act, feedback } = useAct(update);
  const days = monthGrid(shown.year, shown.month);
  const monthLabel = new Date(shown.year, shown.month, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const move = (step: number) =>
    setShown((current) => {
      const date = new Date(current.year, current.month + step, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  const dayPosts = postsOn(data, selected);
  const history = [...data.posts].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Content calendar"
        text="Every post on every account, by day: what's out, what's scheduled and what failed."
        actions={
          <button type="button" className="anc-button anc-button-small" onClick={() => go("cross-post")}>
            <Plus size={16} aria-hidden="true" />
            New post
          </button>
        }
      />
      <Filters
        label="View"
        value={view}
        onChange={setView}
        options={[
          ["calendar", "Calendar"],
          ["history", "History"]
        ]}
      />
      {view === "calendar" ? (
        <>
          <div className="anc-calendar-head">
            <button
              type="button"
              className="anc-button anc-button-small anc-button-ghost"
              onClick={() => move(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <h3 aria-live="polite">{monthLabel}</h3>
            <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => move(1)} aria-label="Next month">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="anc-button anc-button-small anc-button-ghost"
              onClick={() => {
                setShown({ year: new Date().getFullYear(), month: new Date().getMonth() });
                setSelected(today);
              }}
            >
              Today
            </button>
          </div>
          <div className="anc-calendar">
            <div className="anc-calendar-days" aria-hidden="true">
              {weekdayNames.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
            <ol className="anc-calendar-grid" aria-label={`${monthLabel}, pick a day`}>
              {days.map((date) => {
                const posts = postsOn(data, date);
                const inMonth = Number(date.slice(5, 7)) === shown.month + 1;
                return (
                  <li key={date}>
                    <button
                      type="button"
                      className={`anc-calendar-day${inMonth ? "" : " is-outside"}${date === today ? " is-today" : ""}`}
                      aria-pressed={date === selected}
                      onClick={() => setSelected(date)}
                      aria-label={`${longDate(date)}${date === today ? ", today" : ""}: ${posts.length} ${posts.length === 1 ? "post" : "posts"}`}
                    >
                      <span className="anc-calendar-date">{Number(date.slice(8))}</span>
                      {posts.length > 0 && (
                        <span className="anc-calendar-posts">
                          {posts.slice(0, 2).map((post) => (
                            <span key={post.id} className={`anc-calendar-chip is-${post.status}`}>
                              {shortName[post.channel]}
                            </span>
                          ))}
                          {posts.length > 2 && <span className="anc-calendar-chip">+{posts.length - 2}</span>}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <section className="anc-sample" aria-labelledby="day-title">
            <h3 id="day-title">{longDate(selected)}</h3>
            {dayPosts.length === 0 ? (
              <p className="anc-sample-empty">Nothing on this day.</p>
            ) : (
              <ul className="anc-rows">
                {dayPosts.map((post) => (
                  <li key={post.id}>
                    <div>
                      <strong>{post.caption}</strong>
                      <span>
                        {channelNames[post.channel]}, {postTypeNames[post.type].toLowerCase()}, {when(post.at)}
                        {post.status === "failed" && post.reason ? `. ${post.reason}` : ""}
                      </span>
                    </div>
                    <Pill tone={statusPill[post.status].tone}>{statusPill[post.status].text}</Pill>
                    {(post.status === "scheduled" || post.status === "failed") && (
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => act((current) => publishPost(current, post.id, new Date()))}
                      >
                        {post.status === "failed" ? "Try again" : "Post now"}
                        <span className="visually-hidden"> ({post.caption.slice(0, 30)})</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <Feedback feedback={feedback} />
          </section>
        </>
      ) : (
        <div className="anc-table-card">
          <table className="anc-table anc-social-table">
            <caption className="visually-hidden">Every post</caption>
            <thead>
              <tr>
                <th scope="col">Post</th>
                <th scope="col">Account</th>
                <th scope="col">Date</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {history.map((post) => (
                <tr key={post.id}>
                  <th scope="row">
                    {post.caption}
                    {post.status === "failed" && post.reason && <span className="anc-table-sub">{post.reason}</span>}
                  </th>
                  <td data-label="Account">
                    {channelNames[post.channel]}, {postTypeNames[post.type].toLowerCase()}
                  </td>
                  <td data-label="Date">{when(post.at)}</td>
                  <td data-label="Status">
                    <Pill tone={statusPill[post.status].tone}>{statusPill[post.status].text}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
