import Link from "next/link";
import { deleteRuleAction, moveRuleAction, saveRuleAction, toggleRuleAction } from "@/app/actions/rules";
import { ActionForm } from "@/components/ActionForm";
import { type RuleDraft, RuleFields } from "@/components/RuleFields";
import { Empty, MoreLink, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { listSteps, mustAnswer } from "@/lib/answers";
import { facebookAccount, instagramAccount } from "@/lib/connections";
import { type Channel, channelNames } from "@/lib/domain";
import { facebookPosts, instagramPosts } from "@/lib/meta/social";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { templateOptions } from "@/lib/template-options";

const paths: Record<Channel, string> = {
  whatsapp: "/whatsapp/rules",
  instagram: "/instagram/rules",
  facebook: "/facebook/rules"
};
const matchNames = { contains: "contains", exact: "is exactly", regex: "matches" } as const;

async function recentPosts(channel: Channel, timeZone: string) {
  if (channel === "whatsapp") return null;
  const now = new Date();
  if (channel === "facebook") {
    const account = await facebookAccount();
    const result = account ? await facebookPosts(account) : null;
    return result?.ok
      ? result.data.map((post) => ({ id: post.id, caption: post.caption, at: when(post.at, timeZone, now) }))
      : null;
  }
  const account = await instagramAccount();
  const result = account ? await instagramPosts(account) : null;
  return result?.ok
    ? result.data.map((post) => ({ id: post.id, caption: post.caption, at: when(post.at, timeZone, now) }))
    : null;
}

/** One channel's automation rules: the list in the order they're checked, the editor and the last 30 days' log. */
export async function RulesPage({
  channel,
  searchParams
}: {
  channel: Channel;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const query = await searchParams;
  const steps = listSteps(param(query.more), 10);
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const [{ data: rules, error }, { data: log }, templates, flows, { data: connection }] = await Promise.all([
    supabase
      .from("rules")
      .select(
        "id, trigger, name, keywords, match, action, reply, private_reply, template_id, flow_id, post_ids, followers_only, save_lead, position, active"
      )
      .eq("channel", channel)
      .order("position"),
    supabase
      .from("rule_log")
      .select("id, rule_name, outcome, detail, created_at")
      .eq("channel", channel)
      .order("id", { ascending: false })
      .limit(steps * 50),
    channel === "whatsapp"
      ? supabase
          .from("templates")
          .select("id, name, language, category, status, components")
          .eq("status", "APPROVED")
          .order("name")
      : Promise.resolve({ data: [] }),
    channel === "whatsapp"
      ? supabase.from("flows").select("id, name").eq("status", "PUBLISHED").order("name")
      : Promise.resolve({ data: [] }),
    supabase.from("connections").select("connected").eq("kind", channel).maybeSingle()
  ]);
  mustAnswer({ error });
  const list = (rules ?? []) as (RuleDraft & { position: number; active: boolean })[];
  const editing = list.find((rule) => rule.id === param(query.edit)) ?? null;
  const templateChoices = templateOptions(templates.data ?? []).filter(
    (item) => item.headerFormat === "NONE" || item.headerFormat === "TEXT"
  );
  const posts = await recentPosts(channel, settings.time_zone);
  const now = new Date();
  const path = paths[channel];
  const summarise = (rule: RuleDraft) => {
    const on = rule.trigger === "comment" ? "A comment" : "A message";
    const what = rule.keywords.length === 0 ? "anything" : `${matchNames[rule.match]} ${rule.keywords.join(", ")}`;
    const sends =
      rule.action === "template"
        ? "sends a template"
        : rule.action === "flow"
          ? "sends a form"
          : rule.action === "reply"
            ? [rule.reply && "replies publicly", rule.private_reply && "sends a private reply"]
                .filter(Boolean)
                .join(" and ")
            : "replies";
    return `${on} that says ${what} ${sends}${rule.post_ids.length ? ` (on ${rule.post_ids.length} chosen post${rule.post_ids.length === 1 ? "" : "s"})` : ""}.`;
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        title="Automation rules"
        text={`Replies that go out by themselves on ${channelNames[channel]}. Rules are checked from the top; the first match wins.`}
      />
      {!connection?.connected && (
        <Notice href={channel === "whatsapp" ? "/whatsapp/setup" : `/${channel}/settings`} link="Connect it">
          {channelNames[channel]} isn&apos;t connected, so rules can&apos;t reply yet.
        </Notice>
      )}
      <section className="anc-box" aria-labelledby="rule-list">
        <h2 id="rule-list">Rules, in the order they&apos;re checked</h2>
        {list.length === 0 ? (
          <Empty>No rules yet. Add one below.</Empty>
        ) : (
          <ol className="anc-rows">
            {list.map((rule, index) => (
              <li key={rule.id}>
                <span>
                  <strong>
                    {index + 1}. {rule.name}
                  </strong>{" "}
                  {rule.active ? <Pill tone="ink">On</Pill> : <Pill>Off</Pill>}
                  {rule.followers_only && <Pill>Followers only</Pill>}
                  {rule.save_lead && <Pill>Saves a lead</Pill>}
                  <span className="anc-table-sub">{summarise(rule)}</span>
                </span>
                <span className="anc-row-actions">
                  {index > 0 && (
                    <ActionForm
                      action={moveRuleAction}
                      className="anc-row-actions"
                      submit="Move up"
                      busy="Moving..."
                      buttonClass="anc-button anc-button-small anc-button-ghost"
                    >
                      <input type="hidden" name="rule" value={rule.id} />
                      <input type="hidden" name="direction" value="up" />
                    </ActionForm>
                  )}
                  {index < list.length - 1 && (
                    <ActionForm
                      action={moveRuleAction}
                      className="anc-row-actions"
                      submit="Move down"
                      busy="Moving..."
                      buttonClass="anc-button anc-button-small anc-button-ghost"
                    >
                      <input type="hidden" name="rule" value={rule.id} />
                      <input type="hidden" name="direction" value="down" />
                    </ActionForm>
                  )}
                  <ActionForm
                    action={toggleRuleAction}
                    className="anc-row-actions"
                    submit={rule.active ? "Turn off" : "Turn on"}
                    busy="Saving..."
                    buttonClass="anc-button anc-button-small anc-button-ghost"
                  >
                    <input type="hidden" name="rule" value={rule.id} />
                    <input type="hidden" name="active" value={rule.active ? "false" : "true"} />
                  </ActionForm>
                  <Link
                    className="anc-button anc-button-small anc-button-ghost"
                    href={`${path}?edit=${rule.id}#rule-editor`}
                  >
                    Edit
                  </Link>
                  <ActionForm
                    action={deleteRuleAction}
                    className="anc-row-actions"
                    submit="Delete"
                    busy="Deleting..."
                    buttonClass="anc-button anc-button-small anc-button-ghost"
                    confirm={`Delete the rule ${rule.name}?`}
                  >
                    <input type="hidden" name="rule" value={rule.id} />
                  </ActionForm>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="anc-box" id="rule-editor" aria-labelledby="rule-editor-title">
        <h2 id="rule-editor-title">{editing ? `Edit ${editing.name}` : "New rule"}</h2>
        <ActionForm
          key={editing?.id ?? "new"}
          action={saveRuleAction}
          submit={editing ? "Save the rule" : "Add the rule"}
          resetOnDone={!editing}
          footer={
            editing ? (
              <Link className="anc-button anc-button-small anc-button-ghost" href={path}>
                Cancel
              </Link>
            ) : null
          }
        >
          <RuleFields
            channel={channel}
            rule={editing}
            templates={templateChoices.map((item) => ({ id: item.id, name: item.name }))}
            flows={flows.data ?? []}
            posts={posts}
          />
        </ActionForm>
      </section>
      <section className="anc-box" aria-labelledby="rule-log">
        <h2 id="rule-log">Rules log (last 30 days)</h2>
        {(log ?? []).length === 0 ? (
          <Empty>No rule has run yet.</Empty>
        ) : (
          <ol className="anc-rows anc-activity">
            {(log ?? []).map((row) => (
              <li key={row.id}>
                <time dateTime={row.created_at}>{when(row.created_at, settings.time_zone, now)}</time>
                <span>
                  {row.outcome === "failed" ? (
                    <Pill tone="red">Failed</Pill>
                  ) : row.outcome === "skipped" ? (
                    <Pill>Skipped</Pill>
                  ) : (
                    <Pill tone="ink">Sent</Pill>
                  )}{" "}
                  {row.rule_name}. {row.detail}
                </span>
              </li>
            ))}
          </ol>
        )}
        {(log ?? []).length >= steps * 50 && steps < 10 && (
          <MoreLink href={`/${channel}/rules?more=${steps + 1}#rule-log`}>Show older ones</MoreLink>
        )}
      </section>
    </div>
  );
}
