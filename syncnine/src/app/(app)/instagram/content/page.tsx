import type { Metadata } from "next";
import { createPostAction } from "@/app/actions/posts";
import { ActionForm } from "@/components/ActionForm";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PostForm } from "@/components/PostForm";
import { PostList } from "@/components/PostList";
import { MoreLink, Notice, param, Stats, ViewHead } from "@/components/ui";
import { listSteps } from "@/lib/answers";
import { instagramAccount } from "@/lib/connections";
import { utcToZonedInput } from "@/lib/domain";
import { instagramPublishingLimit } from "@/lib/meta/social";
import { postsWith } from "@/lib/posts-query";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";

export const metadata: Metadata = { title: "Instagram content" };

export default async function Page(props: PageProps<"/instagram/content">) {
  await requireAdmin();
  const steps = listSteps(param((await props.searchParams).more), 10);
  const [settings, account] = await Promise.all([getSettings(), instagramAccount()]);
  const [scheduled, drafts, failed, published, limit] = await Promise.all([
    postsWith(["scheduled", "publishing"], "instagram", steps * 30),
    postsWith(["draft"], "instagram", steps * 30),
    postsWith(["failed"], "instagram", steps * 30),
    postsWith(["published"], "instagram", steps * 10),
    account ? instagramPublishingLimit(account) : Promise.resolve(null)
  ]);
  const usage = limit?.ok ? limit.data.data?.[0] : undefined;
  const used = usage?.quota_usage;
  const total = usage?.config?.quota_total ?? 100;
  const nextHour = new Date(Date.now() + 60 * 60_000);
  nextHour.setUTCMinutes(0, 0, 0);
  const more = (count: number, size: number, words: string) =>
    count >= steps * size && steps < 10 ? (
      <MoreLink href={`/instagram/content?more=${steps + 1}`}>{words}</MoreLink>
    ) : null;
  return (
    <div className="anc-social-view">
      <LiveRefresh scope="quiet" />
      <ViewHead
        title="Content"
        text="Publish to Instagram now or later: photos, reels, stories and carousels. Scheduled posts show on the content calendar."
      />
      {!account && (
        <Notice href="/instagram/settings" link="Connect it">
          Instagram isn&apos;t connected.
        </Notice>
      )}
      <Stats
        label="Instagram posts"
        items={[
          ["Scheduled", scheduled.length],
          ["Drafts", drafts.length],
          ["Failed", failed.length],
          ["Posted in 24 hours", used === undefined ? "Unknown" : `${used} of ${total}`]
        ]}
      />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="ig-new-post">
          <h2 id="ig-new-post">New post</h2>
          <ActionForm action={createPostAction} submit="Save" busy="Working..." resetOnDone>
            <PostForm
              fixed="instagram"
              connected={{ instagram: Boolean(account), facebook: false }}
              defaultTime={utcToZonedInput(nextHour, settings.time_zone)}
            />
          </ActionForm>
        </section>
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="ig-scheduled">
            <h2 id="ig-scheduled">Scheduled</h2>
            <PostList rows={scheduled} timeZone={settings.time_zone} empty="Nothing scheduled." canEdit />
            {more(scheduled.length, 30, "Show later posts")}
          </section>
          <section className="anc-box" aria-labelledby="ig-drafts">
            <h2 id="ig-drafts">Drafts</h2>
            <PostList rows={drafts} timeZone={settings.time_zone} empty="No drafts." canEdit />
            {more(drafts.length, 30, "Show more drafts")}
          </section>
          <section className="anc-box" aria-labelledby="ig-failed">
            <h2 id="ig-failed">Failed</h2>
            <PostList rows={failed} timeZone={settings.time_zone} empty="Nothing failed." canEdit />
            {more(failed.length, 30, "Show more failed posts")}
          </section>
          <section className="anc-box" aria-labelledby="ig-published">
            <h2 id="ig-published">Recently published</h2>
            <PostList
              rows={published}
              timeZone={settings.time_zone}
              empty="Nothing published from SyncNine yet."
              canEdit
            />
            {more(published.length, 10, "Show older posts")}
          </section>
        </div>
      </div>
    </div>
  );
}
