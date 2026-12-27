import type { Metadata } from "next";
import Link from "next/link";
import { followUpAction } from "@/app/actions/leads";
import { ActionForm } from "@/components/ActionForm";
import { Empty, MoreLink, Pill, param, ViewHead } from "@/components/ui";
import { listSteps } from "@/lib/answers";
import { dateKey } from "@/lib/domain";
import { getLeadSettings } from "@/lib/lead-settings";
import { dateLabel, type FollowUpState, followUpState, leadName } from "@/lib/leads";
import { chatHref, type LeadRow, leadColumns } from "@/lib/leads-query";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Follow-ups" };

const ghost = "anc-button anc-button-small anc-button-ghost";
const step = 300;

const groups: [Exclude<FollowUpState, "none">, string, string][] = [
  ["overdue", "Overdue", "Nothing overdue."],
  ["today", "Today", "Nothing for today."],
  ["upcoming", "Upcoming", "Nothing coming up."]
];

export default async function Page(props: PageProps<"/leads/follow-ups">) {
  const [staff, settings, leadSettings, supabase, query] = await Promise.all([
    requireStaff(),
    getSettings(),
    getLeadSettings(),
    staffClient(),
    props.searchParams
  ]);
  const mine = param(query.show) === "mine";
  const steps = listSteps(param(query.more), 3);
  const most = steps * step;
  const today = dateKey(new Date(), settings.time_zone);
  let request = supabase
    .from("leads")
    .select(leadColumns)
    .not("follow_up_on", "is", null)
    .order("follow_up_on")
    .limit(most);
  if (mine) request = request.eq("assignee", staff.userId);
  const [{ data, error }, { data: team }] = await Promise.all([
    request,
    supabase.from("staff").select("user_id, name").order("name")
  ]);
  const rows = (data ?? []) as unknown as LeadRow[];
  const people = new Map((team ?? []).map((member) => [member.user_id as string, member.name as string]));

  return (
    <div className="anc-social-view">
      <ViewHead title="Follow-ups" text="Leads with a follow-up date, the longest overdue first." />
      <nav className="anc-filters" aria-label="Show follow-ups">
        <Link className="anc-chip" href="/leads/follow-ups" aria-current={mine ? undefined : "page"}>
          Everyone&apos;s
        </Link>
        <Link className="anc-chip" href="/leads/follow-ups?show=mine" aria-current={mine ? "page" : undefined}>
          Mine
        </Link>
      </nav>
      {error ? (
        <Empty>The follow-ups couldn&apos;t be read. Reload the page to try again.</Empty>
      ) : (
        groups.map(([state, title, empty]) => {
          const items = rows.filter((lead) => followUpState(lead.follow_up_on, today) === state);
          return (
            <section key={state} className="anc-box" aria-labelledby={`follow-${state}`}>
              <h2 id={`follow-${state}`}>
                {title} ({items.length})
              </h2>
              {items.length === 0 ? (
                <Empty>{empty}</Empty>
              ) : (
                <ul className="anc-rows">
                  {items.map((lead) => {
                    const name = leadName(lead);
                    const chat = chatHref(lead);
                    return (
                      <li key={lead.id}>
                        <div>
                          <span>
                            <strong>{name}</strong>{" "}
                            <Pill tone={state === "overdue" ? "red" : state === "today" ? "ink" : "plain"}>
                              {dateLabel(lead.follow_up_on, today)}
                            </Pill>{" "}
                            <Pill>{leadSettings.stageNames[lead.stage]}</Pill>
                          </span>
                          {(lead.follow_up_note || lead.need) && <span>{lead.follow_up_note || lead.need}</span>}
                          <span>{(lead.assignee && people.get(lead.assignee)) || "Nobody yet"}</span>
                        </div>
                        <div className="anc-row-actions">
                          <Link className={ghost} href={`/leads/${lead.id}`}>
                            Open
                            <span className="visually-hidden"> {name}</span>
                          </Link>
                          {chat && (
                            <Link className={ghost} href={chat}>
                              Chat
                              <span className="visually-hidden"> with {name}</span>
                            </Link>
                          )}
                          <ActionForm
                            action={followUpAction}
                            className="anc-row-actions"
                            label={`Follow-up for ${name}`}
                          >
                            <input type="hidden" name="lead" value={lead.id} />
                            <button type="submit" name="move" value="done" className={ghost}>
                              Done
                            </button>
                            <button type="submit" name="move" value="tomorrow" className={ghost}>
                              Tomorrow
                            </button>
                            <button type="submit" name="move" value="week" className={ghost}>
                              In a week
                            </button>
                          </ActionForm>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })
      )}
      {rows.length >= most &&
        (steps < 3 ? (
          <MoreLink href={`/leads/follow-ups?${mine ? "show=mine&" : ""}more=${steps + 1}`}>Show later ones</MoreLink>
        ) : (
          <p className="anc-field-help">Showing the first {most}.</p>
        ))}
    </div>
  );
}
