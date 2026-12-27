import type { Metadata } from "next";
import Link from "next/link";
import { addLeadAction } from "@/app/actions/leads";
import { ActionForm } from "@/components/ActionForm";
import { LiveRefresh } from "@/components/LiveRefresh";
import { FollowUpPill, LeadCard } from "@/components/leads/LeadCard";
import { Empty, MoreLink, Pill, param, Stats, ViewHead, when } from "@/components/ui";
import { listSteps } from "@/lib/answers";
import { channelNames, dateKey, safeSearch, zonedTimeToUtc } from "@/lib/domain";
import { isUuid } from "@/lib/forms";
import { getLeadSettings } from "@/lib/lead-settings";
import {
  leadName,
  leadSourceNames,
  leadSources,
  leadStages,
  manualSources,
  openStages,
  safeSource,
  safeStage,
  shiftDate,
  weekStart
} from "@/lib/leads";
import { chatHref, type LeadRow, leadColumns } from "@/lib/leads-query";
import { getSettings } from "@/lib/settings";
import { isAdminRole, requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leads" };

const boardOpen = 300;
const boardClosed = 100;
const listStep = 200;

export default async function Page(props: PageProps<"/leads">) {
  const [staff, settings, leadSettings, supabase, query] = await Promise.all([
    requireStaff(),
    getSettings(),
    getLeadSettings(),
    staffClient(),
    props.searchParams
  ]);
  const now = new Date();
  const today = dateKey(now, settings.time_zone);
  const startOf = (date: string) =>
    (zonedTimeToUtc(`${date}T00:00`, settings.time_zone) ?? new Date(`${date}T00:00:00Z`)).toISOString();
  const names = leadSettings.stageNames;
  const list = param(query.view) === "list";
  const stage = safeStage(param(query.stage));
  const source = safeSource(param(query.source));
  const personParam = param(query.person);
  const person = personParam === "nobody" || isUuid(personParam) ? personParam : "";
  const search = safeSearch(param(query.q));
  const steps = listSteps(param(query.more), 5);
  const listMost = steps * listStep;

  const leads = () => {
    let request = supabase.from("leads").select(leadColumns).order("created_at", { ascending: false });
    if (source) request = request.eq("source", source);
    if (person === "nobody") request = request.is("assignee", null);
    else if (person) request = request.eq("assignee", person);
    if (search) {
      request = request.or(
        `name.ilike.%${search}%,username.ilike.%${search}%,phone.ilike.%${search}%,need.ilike.%${search}%`
      );
    }
    return request;
  };
  const count = () => supabase.from("leads").select("id", { count: "exact", head: true });
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const listRequest = stage ? leads().eq("stage", stage) : leads();
  const [opened, closed, listed, { data: team }, newThisWeek, due, won] = await Promise.all([
    list
      ? none
      : leads()
          .in("stage", stage ? [stage] : [...openStages])
          .limit(boardOpen),
    // The board shows what was won and lost in the last 30 days; the list shows everything.
    list || stage
      ? none
      : leads()
          .in("stage", ["won", "lost"])
          .gte("closed_at", startOf(shiftDate(today, -30)))
          .limit(boardClosed),
    list ? listRequest.limit(listMost) : none,
    supabase.from("staff").select("user_id, name").order("name"),
    count().gte("created_at", startOf(weekStart(today))),
    count().lte("follow_up_on", today),
    count()
      .eq("stage", "won")
      .gte("closed_at", startOf(`${today.slice(0, 7)}-01`))
  ]);
  const failed = Boolean(opened.error || closed.error || listed.error);
  const rows = [...(opened.data ?? []), ...(closed.data ?? []), ...(listed.data ?? [])] as unknown as LeadRow[];
  const people = new Map((team ?? []).map((member) => [member.user_id as string, member.name as string]));
  const personName = (id: string | null) => (id ? (people.get(id) ?? "") : "");
  const filtered = Boolean(stage || source || person || search);
  const href = (view: "board" | "list", more = "") => {
    const next = new URLSearchParams();
    if (view === "list") next.set("view", "list");
    for (const [key, value] of Object.entries({ stage, source, person, q: search })) if (value) next.set(key, value);
    if (more) next.set("more", more);
    const text = next.toString();
    return text ? `/leads?${text}` : "/leads";
  };
  const shownStages = stage ? [stage] : leadStages;
  const full = list ? rows.length >= listMost : (opened.data ?? []).length >= boardOpen;

  return (
    <div className="anc-social-view">
      <LiveRefresh scope="inbox" />
      <ViewHead
        title="Leads"
        text="Everyone who asked about something on WhatsApp, Instagram or Facebook, and the ones you add."
        actions={
          <>
            <a className="anc-button anc-button-small" href="#add-lead">
              Add a lead
            </a>
            {isAdminRole(staff.role) && (
              <a className="anc-button anc-button-small anc-button-ghost" href="/api/export/leads" download>
                Download CSV
              </a>
            )}
          </>
        }
      />
      <Stats
        label="Leads"
        items={[
          ["New this week", newThisWeek.count ?? 0],
          ["Follow-ups due", due.count ?? 0],
          [`${names.won} this month`, won.count ?? 0]
        ]}
      />
      <nav className="anc-filters" aria-label="Show leads as">
        <Link className="anc-chip" href={href("board")} aria-current={list ? undefined : "page"}>
          Board
        </Link>
        <Link className="anc-chip" href={href("list")} aria-current={list ? "page" : undefined}>
          List
        </Link>
      </nav>
      <search>
        <form className="anc-fields" action="/leads" method="get">
          {list && <input type="hidden" name="view" value="list" />}
          <div className="anc-field-row">
            <div>
              <label htmlFor="lead-search">Search</label>
              <input id="lead-search" type="search" name="q" defaultValue={search} placeholder="Name, number or need" />
            </div>
            <div>
              <label htmlFor="lead-stage">Stage</label>
              <select id="lead-stage" name="stage" defaultValue={stage ?? ""}>
                <option value="">Every stage</option>
                {leadStages.map((item) => (
                  <option key={item} value={item}>
                    {names[item]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="lead-source">Source</label>
              <select id="lead-source" name="source" defaultValue={source ?? ""}>
                <option value="">Every source</option>
                {leadSources.map((item) => (
                  <option key={item} value={item}>
                    {leadSourceNames[item]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="lead-person">Assigned to</label>
              <select id="lead-person" name="person" defaultValue={person}>
                <option value="">Everyone</option>
                <option value="nobody">Nobody yet</option>
                {(team ?? []).map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="anc-form-actions">
            <button type="submit" className="anc-button anc-button-small anc-button-ghost">
              Show
            </button>
            {filtered && (
              <Link
                className="anc-button anc-button-small anc-button-ghost"
                href={list ? "/leads?view=list" : "/leads"}
              >
                Clear
              </Link>
            )}
          </div>
        </form>
      </search>
      {failed ? (
        <Empty>The leads couldn&apos;t be read. Reload the page to try again.</Empty>
      ) : rows.length === 0 ? (
        <Empty>
          {filtered
            ? "No leads match."
            : "No leads yet. They arrive from forms, keyword rules, lead links and ads, or add one below."}
        </Empty>
      ) : list ? (
        <section className="anc-table-card" aria-labelledby="lead-list">
          <h2 id="lead-list" className="visually-hidden">
            Leads
          </h2>
          <div className="anc-table-wrap">
            <table className="anc-table anc-social-table">
              <thead>
                <tr>
                  <th scope="col">Lead</th>
                  <th scope="col">Source</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Assigned to</th>
                  <th scope="col">Follow-up</th>
                  <th scope="col">Came in</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((lead) => {
                  const chat = chatHref(lead);
                  return (
                    <tr key={lead.id}>
                      <th scope="row">
                        <Link className="anc-inline-link" href={`/leads/${lead.id}`}>
                          {leadName(lead)}
                        </Link>
                        {lead.need && <span className="anc-table-sub">{lead.need}</span>}
                        {chat && (
                          <Link className="anc-inline-link anc-table-sub" href={chat}>
                            Open chat
                            <span className="visually-hidden"> with {leadName(lead)}</span>
                          </Link>
                        )}
                      </th>
                      <td data-label="Source">
                        {lead.source_detail || leadSourceNames[lead.source]}
                        {lead.channel && <span className="anc-table-sub">{channelNames[lead.channel]}</span>}
                      </td>
                      <td data-label="Stage">
                        <Pill tone={lead.stage === "won" ? "ink" : "plain"}>{names[lead.stage]}</Pill>
                        {lead.lost_reason && <span className="anc-table-sub">{lead.lost_reason}</span>}
                      </td>
                      <td data-label="Assigned to">{personName(lead.assignee) || "Nobody yet"}</td>
                      <td data-label="Follow-up">
                        {lead.follow_up_on ? <FollowUpPill date={lead.follow_up_on} today={today} /> : "None"}
                      </td>
                      <td data-label="Came in">{when(lead.created_at, settings.time_zone, now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <div className="anc-board">
          {shownStages.map((item) => {
            const cards = rows.filter((lead) => lead.stage === item);
            return (
              <section key={item} className="anc-column" aria-labelledby={`stage-${item}`}>
                <h2 id={`stage-${item}`}>
                  {names[item]} <span>{cards.length}</span>
                </h2>
                {cards.length === 0 ? (
                  <p className="anc-column-empty">None</p>
                ) : (
                  <ul>
                    {cards.map((lead) => (
                      <LeadCard
                        key={lead.id}
                        lead={lead}
                        names={names}
                        today={today}
                        person={personName(lead.assignee)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      {!list && !stage && rows.length > 0 && (
        <p className="anc-field-help">
          {names.won} and {names.lost} show the last 30 days. The list has all of them.
        </p>
      )}
      {list && full && steps < 5 && <MoreLink href={href("list", String(steps + 1))}>Show older leads</MoreLink>}
      {full && !(list && steps < 5) && (
        <p className="anc-field-help">
          Showing the newest {list ? listMost : boardOpen}. Search or filter to find older ones.
        </p>
      )}
      <section className="anc-box" id="add-lead" aria-labelledby="add-lead-title">
        <h2 id="add-lead-title">Add a lead</h2>
        <p className="anc-field-help">
          For phone calls, walk-ins and referrals. If the number already has an open lead, that one is updated.
        </p>
        <ActionForm action={addLeadAction} submit="Add the lead" busy="Adding...">
          <div className="anc-field-row">
            <div>
              <label htmlFor="add-name">Name</label>
              <input id="add-name" name="name" maxLength={120} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="add-phone">Number with country code</label>
              <input
                id="add-phone"
                name="phone"
                inputMode="tel"
                maxLength={30}
                autoComplete="off"
                placeholder="919876543210"
              />
            </div>
          </div>
          <label htmlFor="add-need">What they want</label>
          <input id="add-need" name="need" maxLength={500} autoComplete="off" />
          <div className="anc-field-row">
            <div>
              <label htmlFor="add-how">How they got in touch</label>
              <select id="add-how" name="how">
                {manualSources.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="add-assignee">Assigned to</label>
              <select id="add-assignee" name="assignee" defaultValue="auto">
                <option value="auto">As in Lead settings</option>
                <option value="">Nobody yet</option>
                {(team ?? []).map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="add-follow-up">Follow-up date (optional)</label>
              <input id="add-follow-up" name="follow_up_on" type="date" min={today} />
            </div>
          </div>
          <label htmlFor="add-note">Note (optional)</label>
          <textarea id="add-note" name="note" rows={2} maxLength={2000} />
        </ActionForm>
      </section>
    </div>
  );
}
