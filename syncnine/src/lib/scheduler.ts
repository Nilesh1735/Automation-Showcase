import "server-only";
import { renewInstagramToken } from "@/lib/connect";
import { campaignBatchSize } from "@/lib/env";
import { callsLeft } from "@/lib/call-budget";
import { addLog } from "@/lib/logs";
import { sendWhatsAppTemplate, type TemplateRow } from "@/lib/outbound";
import { type PostRow, publishPost } from "@/lib/publishing";
import { signedMediaUrl } from "@/lib/storage";
import { checkLicence, sendingPaused } from "@/lib/subscription";
import { serviceClient } from "@/lib/supabase/server";
import { templateShape } from "@/lib/templates";

type CampaignRow = {
  id: string;
  name: string;
  status: string;
  variables: Record<string, { column?: string; text?: string }>;
  header_media_path: string;
  templates: TemplateRow | null;
};

/** The value for each template variable, from the recipient's own columns or a fixed text. Pure, so it is tested. */
export function campaignValues(
  variables: Record<string, { column?: string; text?: string }>,
  count: number,
  recipient: { name: string; values: Record<string, string> }
) {
  return Array.from({ length: count }, (_, index) => {
    const source = variables[String(index + 1)] ?? {};
    if (source.column) {
      const value = source.column === "__name" ? recipient.name : recipient.values[source.column];
      // An empty cell falls back to the campaign's words for it, if any.
      return (value ?? "").trim() || (source.text ?? "").trim();
    }
    return (source.text ?? "").trim();
  });
}

const callsPerRecipient = 12;
const callsPerPost = 22;

/** Sends the next batch of due campaign messages. Returns how many were tried. */
export async function runCampaigns(now = new Date()) {
  const db = serviceClient();
  await db.from("campaigns").update({ status: "sending" }).eq("status", "scheduled").lte("send_at", now.toISOString());
  const { data: campaigns } = await db
    .from("campaigns")
    .select("id, name, status, variables, header_media_path, templates(id, name, language, status, components)")
    .eq("status", "sending")
    .order("send_at")
    .limit(5);
  const { data: settings } = await db.from("settings").select("opt_in_only").maybeSingle();
  let budget = campaignBatchSize();
  let tried = 0;
  for (const campaign of (campaigns ?? []) as unknown as CampaignRow[]) {
    if (budget <= 0) break;
    const template = campaign.templates;
    const { data: recipients } = await db
      .from("campaign_recipients")
      .select("id, phone, name, values")
      .eq("campaign_id", campaign.id)
      .eq("status", "pending")
      .order("id")
      .limit(budget);
    if (!recipients || recipients.length === 0 || !template) {
      await db.from("campaigns").update({ status: "done", finished_at: now.toISOString() }).eq("id", campaign.id);
      await addLog(
        "campaign",
        template
          ? `Campaign ${campaign.name} finished.`
          : `Campaign ${campaign.name} stopped: its template was deleted.`,
        {
          channel: "whatsapp",
          level: template ? "info" : "error"
        }
      );
      continue;
    }
    const shape = templateShape(template.components);
    const headerType = shape.headerFormat === "IMAGE" ? "image" : shape.headerFormat === "VIDEO" ? "video" : "document";
    // Meta fetches the header file when each message goes, so the link lasts a day.
    const headerLink =
      shape.needsMedia && campaign.header_media_path ? await signedMediaUrl(campaign.header_media_path, 86_400) : null;
    for (const recipient of recipients) {
      // Each message takes about 10 outside calls; the rest go out in the next minute's run.
      if (callsLeft() < callsPerRecipient) return tried;
      budget -= 1;
      tried += 1;
      // Claim the row first, so two overlapping runs can't both send it.
      const { data: claimed } = await db
        .from("campaign_recipients")
        .update({ status: "sent", sent_at: new Date().toISOString() })
        .eq("id", recipient.id)
        .eq("status", "pending")
        .select("id");
      if (!claimed || claimed.length === 0) continue;
      const values = campaignValues(campaign.variables, shape.bodyVariables, {
        name: recipient.name ?? "",
        values: (recipient.values ?? {}) as Record<string, string>
      });
      const result = await sendWhatsAppTemplate(
        recipient.phone,
        template,
        {
          body: values,
          header: headerLink ? { type: headerType, link: headerLink } : undefined
        },
        {
          sender: "campaign",
          note: `Campaign ${campaign.name}`,
          name: recipient.name ?? "",
          optInOnly: Boolean(settings?.opt_in_only)
        }
      );
      const skipped = !result.ok && /STOP|opted in/.test(result.error);
      await db
        .from("campaign_recipients")
        .update(
          result.ok
            ? { meta_id: result.id || null }
            : { status: skipped ? "skipped" : "failed", error: result.error.slice(0, 500) }
        )
        .eq("id", recipient.id);
    }
  }
  return tried;
}

/** Publishes due posts and moves Instagram videos that are still processing along. */
export async function runPosts(now = new Date()) {
  const db = serviceClient();
  const { data: due } = await db
    .from("posts")
    .select("id, channel, kind, caption, media, status, publish_at, repeat_weekly, container_id, attempts")
    // Due posts, and Instagram videos still processing (they have a container). A post another run is publishing
    // right now has no container yet, so it isn't picked up twice.
    .or(
      `and(status.eq.scheduled,publish_at.lte.${now.toISOString()}),and(status.eq.publishing,container_id.not.is.null)`
    )
    .order("publish_at")
    .limit(10);
  let done = 0;
  for (const post of (due ?? []) as PostRow[]) {
    // A carousel takes up to about 20 outside calls; later posts go out in the next minute's run.
    if (callsLeft() < callsPerPost) break;
    // Claim the row first, so two overlapping runs can't both publish it.
    const claim =
      post.status === "scheduled"
        ? db.from("posts").update({ status: "publishing" }).eq("id", post.id).eq("status", "scheduled")
        : db
            .from("posts")
            .update({ attempts: post.attempts + 1 })
            .eq("id", post.id)
            .eq("attempts", post.attempts);
    const { data: claimed } = await claim.select("id");
    if (!claimed || claimed.length === 0) continue;
    await publishPost(post);
    done += 1;
  }
  return done;
}

/** Old rows that are no longer needed: the rules log after 30 days, logs after 90. */
export async function tidyUp(now = new Date()) {
  const db = serviceClient();
  const days = (count: number) => new Date(now.getTime() - count * 24 * 60 * 60_000).toISOString();
  await db.from("rule_log").delete().lt("created_at", days(30));
  await db.from("logs").delete().lt("created_at", days(90));
}

export async function runScheduler(now = new Date()) {
  try {
    await checkLicence(now);
  } catch (error) {
    console.error(`SyncNine: the subscription check failed (${error instanceof Error ? error.message : error}).`);
  }
  // While paused, campaigns and posts wait as they are (nothing is marked failed) and go out once it's paid.
  if (now.getUTCMinutes() === 0) {
    await tidyUp(now);
    await renewInstagramToken(now);
  }
  // Posts go first, as they are due at a set time; campaigns use the calls left in this run (call-budget.ts).
  const paused = await sendingPaused();
  const posts = paused ? 0 : await runPosts(now);
  const campaigns = paused ? 0 : await runCampaigns(now);
  return { campaigns, posts };
}
