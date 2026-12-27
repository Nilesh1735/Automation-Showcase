import type { Metadata } from "next";
import Link from "next/link";
import { createPostAction } from "@/app/actions/posts";
import { ActionForm } from "@/components/ActionForm";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PostForm } from "@/components/PostForm";
import { PostList } from "@/components/PostList";
import { MoreLink, Notice, param, ViewHead } from "@/components/ui";
import { listSteps } from "@/lib/answers";
import { facebookAccount, instagramAccount } from "@/lib/connections";
import { utcToZonedInput } from "@/lib/domain";
import { postsWith } from "@/lib/posts-query";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";

export const metadata: Metadata = { title: "Cross-post" };

export default async function Page(props: PageProps<"/posts/cross-post">) {
  await requireAdmin();
  const steps = listSteps(param((await props.searchParams).more), 10);
  const [settings, instagram, facebook] = await Promise.all([getSettings(), instagramAccount(), facebookAccount()]);
  const recent = await postsWith(["draft", "scheduled", "publishing", "published", "failed"], undefined, steps * 20);
  const nextHour = new Date(Date.now() + 60 * 60_000);
  nextHour.setUTCMinutes(0, 0, 0);
  const connected = { instagram: Boolean(instagram), facebook: Boolean(facebook) };
  return (
    <div className="anc-social-view">
      <LiveRefresh scope="quiet" />
      <ViewHead
        title="Cross-post"
        text="One caption and the same photos to Instagram and Facebook, now or later."
        actions={
          <Link className="anc-button anc-button-small anc-button-ghost" href="/posts/calendar">
            Open the calendar
          </Link>
        }
      />
      {!instagram && !facebook && (
        <Notice href="/facebook/settings" link="Connect Facebook">
          Connect Facebook or Instagram first.
        </Notice>
      )}
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="cross-new">
          <h2 id="cross-new">New post</h2>
          <ActionForm action={createPostAction} submit="Save" busy="Working..." resetOnDone>
            <PostForm connected={connected} defaultTime={utcToZonedInput(nextHour, settings.time_zone)} />
          </ActionForm>
        </section>
        <section className="anc-box" aria-labelledby="cross-recent">
          <h2 id="cross-recent">Latest posts</h2>
          <PostList rows={recent} timeZone={settings.time_zone} empty="No posts yet." canEdit />
          {recent.length >= steps * 20 && steps < 10 && (
            <MoreLink href={`/posts/cross-post?more=${steps + 1}`}>Show older posts</MoreLink>
          )}
        </section>
      </div>
    </div>
  );
}
