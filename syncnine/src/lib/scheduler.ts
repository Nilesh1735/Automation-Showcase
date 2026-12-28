import "server-only";
import { callsLeft } from "@/lib/call-budget";
import { maxTries, nextHold, noHold } from "@/lib/campaign-hold";
import { renewInstagramToken } from "@/lib/connect";
import { serviceClient } from "@/lib/db/server";
import { campaignBatchSize } from "@/lib/env";
import { addLog } from "@/lib/logs";
import { type SendResult, sendWhatsAppTemplate, type TemplateRow } from "@/lib/outbound";
import { logProblem } from "@/lib/problem";
import { type PostRow, publishColumns, publishPost } from "@/lib/publishing";
import { signedMediaUrl } from "@/lib/storage";
import { checkLicence, sendingPaused } from "@/lib/subscription";
import { templateShape } from "@/lib/templates";

type CampaignRow = {
  id: string;
  name: string;
  status: string;
  variables: Record<string, { column?: string; text?: string }>;
  header_media_path: string;
  holds: number;
  held_since: string | null;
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
    .select(
      "id, name, status, variables, header_media_path, holds, held_since, templates(id, name, language, status, components)"
    )
    .eq("status", "sending")
    .or(`hold_until.is.null,hold_until.lte.${now.toISOString()}`)
    .order("send_at")
    .limit(5);
  if (!campaigns?.length) return 0;
  const { data: settings, error: settingsError } = await db.from("settings").select("opt_in_only").maybeSingle();
  // Without the settings nobody knows whether people must have opted in, so this run sends nothing.
  if (settingsError) return 0;
  let budget = campaignBatchSize();
  let tried = 0;
  for (const campaign of campaigns as unknown as CampaignRow[]) {
    if (budget <= 0) break;
    const template = campaign.templates;
    let { holds, held_since: heldSince } = campaign;
    const { data: recipients, error: listError } = await db
      .from("campaign_recipients")
      .select("id, phone, name, values, tries")
      .eq("campaign_id", campaign.id)
      .eq("status", "pending")
      .order("tries")
      .order("id")
      .limit(budget);
    // An unanswered query isn't an empty list: the campaign stays as it is for the next run.
    if (listError) return tried;
    if (recipients.length === 0 || !template) {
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
      let result: SendResult;
      try {
        result = await sendWhatsAppTemplate(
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
            optInOnly: Boolean(settings?.opt_in_only),
            retryLater: true
          }
        );
      } catch {
        // Only the steps before sending can throw (opening the chat, checking for STOP), so nothing went out.
        result = { ok: false, error: "The database didn't answer.", trouble: "meta" };
      }
      if (!result.ok && result.trouble) {
        const tries = Number(recipient.tries ?? 0) + 1;
        await db
          .from("campaign_recipients")
          .update(
            result.maybeSent
              ? { status: "failed", error: "Meta didn't answer in time, so this one may have arrived.", tries }
              : tries >= maxTries
                ? { status: "failed", error: result.error.slice(0, 500), tries }
                : { status: "pending", sent_at: null, tries }
          )
          .eq("id", recipient.id);
        const hold = nextHold({ holds, held_since: heldSince }, result.trouble, result.error, now);
        // Only while it's still sending: someone may have pressed Stop in the meantime.
        await db.from("campaigns").update(hold).eq("id", campaign.id).eq("status", "sending");
        if (holds === 0 || hold.status === "paused") {
          await addLog(
            "campaign",
            hold.status === "paused"
              ? `Campaign ${campaign.name} is paused after a day of trying: ${result.error}`
              : `Campaign ${campaign.name} is on hold and tries again by itself: ${result.error}`,
            { channel: "whatsapp", level: "error" }
          );
        }
        // Every campaign uses the same number, so the others wait for the next run too.
        return tried;
      }
      if (result.ok && holds > 0) {
        await db.from("campaigns").update(noHold).eq("id", campaign.id);
        await addLog("campaign", `Campaign ${campaign.name} is sending again.`, { channel: "whatsapp" });
        holds = 0;
        heldSince = null;
      }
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
    .select(publishColumns)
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
  // Shown under API setup. The health check looks at the directory's own note instead (worker.ts).
  await serviceClient().from("settings").update({ last_tick_at: now.toISOString() }).eq("id", true);
  try {
    await checkLicence(now);
  } catch (error) {
    logProblem("the subscription check failed", { error: error instanceof Error ? error.message : String(error) });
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
