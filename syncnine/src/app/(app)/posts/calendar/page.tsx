import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PostList, type PostListRow } from "@/components/PostList";
import { param, ViewHead } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { dateKey, monthGrid, parseMonth, shiftMonth, zonedTimeToUtc } from "@/lib/domain";
import { isUuid } from "@/lib/forms";
import { postColumns } from "@/lib/posts-query";
import { postKindNames } from "@/lib/publishing";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Content calendar" };

const monthName = (year: number, month: number) =>
  new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
const key = ({ year, month }: { year: number; month: number }) => `${year}-${String(month).padStart(2, "0")}`;

export default async function Page(props: PageProps<"/posts/calendar">) {
  await requireAdmin();
  const query = await props.searchParams;
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const now = new Date();
  const month = parseMonth(param(query.month), now, settings.time_zone);
  const days = monthGrid(month.year, month.month);
  const start = zonedTimeToUtc(`${days[0]}T00:00`, settings.time_zone) ?? now;
  const end = new Date(
    (zonedTimeToUtc(`${days[days.length - 1]}T00:00`, settings.time_zone) ?? now).getTime() + 24 * 3600_000
  );
  const { data, error } = await supabase
    .from("posts")
    .select(postColumns)
    .neq("status", "draft")
    .gte("publish_at", start.toISOString())
    .lt("publish_at", end.toISOString())
    .order("publish_at")
    .limit(500);
  mustAnswer({ error });
  const posts = (data ?? []) as PostListRow[];
  const byDay = new Map<string, PostListRow[]>();
  for (const post of posts) {
    const day = dateKey(new Date(post.published_at ?? post.publish_at ?? now), settings.time_zone);
    byDay.set(day, [...(byDay.get(day) ?? []), post]);
  }
  const today = dateKey(now, settings.time_zone);
  const thisMonth = key(month);
  const selected = posts.find((post) => post.id === param(query.post) && isUuid(post.id));
  const selectedDay = /^\d{4}-\d{2}-\d{2}$/.test(param(query.day)) ? param(query.day) : "";
  const dayPosts = selected ? [selected] : selectedDay ? (byDay.get(selectedDay) ?? []) : [];

  return (
    <div className="anc-social-view">
      <LiveRefresh scope="quiet" />
      <ViewHead
        title="Content calendar"
        text="Every scheduled and published post by day. Open a post to cancel it or try it again."
        actions={
          <Link className="anc-button anc-button-small" href="/posts/cross-post">
            New post
          </Link>
        }
      />
      <div className="anc-calendar-head">
        <Link
          className="anc-button anc-button-small anc-button-ghost"
          href={`/posts/calendar?month=${key(shiftMonth(month, -1))}`}
        >
          Previous<span className="visually-hidden"> month</span>
        </Link>
        <h2>{monthName(month.year, month.month)}</h2>
        <Link
          className="anc-button anc-button-small anc-button-ghost"
          href={`/posts/calendar?month=${key(shiftMonth(month, 1))}`}
        >
          Next<span className="visually-hidden"> month</span>
        </Link>
      </div>
      <div className="anc-calendar">
        <div className="anc-calendar-days" aria-hidden="true">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <ol className="anc-calendar-grid" aria-label={`Posts in ${monthName(month.year, month.month)}`}>
          {days.map((day) => {
            const list = byDay.get(day) ?? [];
            const inMonth = day.startsWith(thisMonth);
            return (
              <li key={day}>
                <div className={`anc-calendar-day${inMonth ? "" : " is-outside"}${day === today ? " is-today" : ""}`}>
                  <Link
                    className="anc-calendar-date"
                    href={`/posts/calendar?month=${thisMonth}&day=${day}#day`}
                    aria-current={day === selectedDay ? "date" : undefined}
                  >
                    {Number(day.slice(8))}
                    <span className="visually-hidden">
                      {` ${day}, ${list.length} post${list.length === 1 ? "" : "s"}`}
                    </span>
                  </Link>
                  {list.length > 0 && (
                    <span className="anc-calendar-posts" aria-hidden="true">
                      {list.slice(0, 3).map((post) => (
                        <span key={post.id} className={`anc-calendar-chip is-${post.status}`}>
                          {post.channel === "instagram" ? "IG" : "FB"} {postKindNames[post.kind].toLowerCase()}
                        </span>
                      ))}
                      {list.length > 3 && <span className="anc-calendar-chip">+{list.length - 3}</span>}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {(selected || selectedDay) && (
        <section className="anc-box" id="day" aria-labelledby="day-title">
          <h2 id="day-title">{selected ? "Post" : selectedDay}</h2>
          <PostList rows={dayPosts} timeZone={settings.time_zone} empty="Nothing on this day." canEdit />
        </section>
      )}
    </div>
  );
}
