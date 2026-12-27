"use client";

import { Download, Plus } from "lucide-react";
import { type FormEvent, type Ref, useState } from "react";
import { Feedback, Filters, inboxView, Pill, Stats, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import { addDays, dateString } from "@/lib/samples/common";
import { channelNames, conversationFor, type LeadWay, leadArrives, leadWays, memberName, type SocialData } from "@/lib/samples/social";
import {
  addLeadByHand,
  addLeadNote,
  assignLead,
  dayLabel,
  deleteLead,
  findLeads,
  followUpState,
  isOpenStage,
  type Lead,
  type LeadFilter,
  type LeadStage,
  leadById,
  leadCounts,
  leadName,
  leadOrigin,
  leadSourceNames,
  leadSources,
  leadStages,
  leadsCsv,
  manualSources,
  moveLead,
  nextLeadStage,
  setFollowUp
} from "@/lib/samples/social-leads";

type HeadProps = ViewProps & { headingRef: Ref<HTMLHeadingElement> };

const ghost = "anc-button anc-button-small anc-button-ghost";

/** Overdue in red, today in ink, later ones plain. */
function FollowUpPill({ date }: { date: string }) {
  const state = followUpState(date, dateString(new Date()));
  if (state === "none") return null;
  return (
    <Pill tone={state === "overdue" ? "red" : state === "today" ? "ink" : "plain"}>
      {state === "overdue" ? "Overdue," : "Follow up"} {state === "today" ? "today" : dayLabel(date)}
    </Pill>
  );
}

function ChatButton({ lead, data, go, label = "Chat" }: Pick<ViewProps, "data" | "go"> & { lead: Lead; label?: string }) {
  const chat = lead.channel ? conversationFor(data, lead.channel, lead.contactId) : null;
  if (!chat) return null;
  return (
    <button type="button" className={ghost} onClick={() => go(inboxView[chat.channel], chat.id)}>
      {label}
      <span className="visually-hidden"> with {leadName(data, lead)}</span>
    </button>
  );
}

function TeamOptions({ data }: Pick<ViewProps, "data">) {
  return data.team.map((member) => (
    <option key={member.id} value={member.id}>
      {member.name}
    </option>
  ));
}

function LeadCard({ lead, data, go, onMove }: Pick<ViewProps, "data" | "go"> & { lead: Lead; onMove: (stage: LeadStage) => void }) {
  const name = leadName(data, lead);
  const next = nextLeadStage(lead.stage);
  return (
    <li className="anc-lead-card">
      <h4>{name}</h4>
      {lead.need && <p>{lead.need}</p>}
      <p className="anc-lead-meta">{leadOrigin(lead, channelNames)}</p>
      <p className="anc-lead-meta">
        {memberName(data, lead.assignee) || "Nobody yet"}
        {lead.enquiries > 1 ? `. Asked ${lead.enquiries} times` : ""}
      </p>
      {lead.lostReason && <p className="anc-lead-meta">{lead.lostReason}</p>}
      <div className="anc-lead-tags">
        <FollowUpPill date={lead.followUpOn} />
      </div>
      <div className="anc-lead-actions">
        <button type="button" className={ghost} onClick={() => go("leads", lead.id)}>
          Open<span className="visually-hidden"> {name}</span>
        </button>
        <ChatButton lead={lead} data={data} go={go} />
        {next && (
          <button type="button" className={ghost} onClick={() => onMove(next)}>
            Move to {data.leadSettings.stageNames[next]}
            <span className="visually-hidden">: {name}</span>
          </button>
        )}
      </div>
    </li>
  );
}

function LeadTable({ leads, data, go }: Pick<ViewProps, "data" | "go"> & { leads: Lead[] }) {
  return (
    <div className="anc-table-card">
      <table className="anc-table anc-social-table">
        <caption className="visually-hidden">Leads</caption>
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
          {leads.map((lead) => (
            <tr key={lead.id}>
              <th scope="row">
                <button type="button" className="anc-inline-button" onClick={() => go("leads", lead.id)}>
                  {leadName(data, lead)}
                </button>
                <span className="anc-table-sub">{lead.need}</span>
              </th>
              <td data-label="Source">{leadOrigin(lead, channelNames)}</td>
              <td data-label="Stage">
                <Pill tone={lead.stage === "won" ? "ink" : "plain"}>{data.leadSettings.stageNames[lead.stage]}</Pill>
                {lead.lostReason && <span className="anc-table-sub">{lead.lostReason}</span>}
              </td>
              <td data-label="Assigned to">{memberName(data, lead.assignee) || "Nobody yet"}</td>
              <td data-label="Follow-up">{lead.followUpOn ? <FollowUpPill date={lead.followUpOn} /> : "None"}</td>
              <td data-label="Came in">{when(lead.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AddLead({
  data,
  onAdd
}: Pick<ViewProps, "data"> & { onAdd: (change: (data: SocialData) => ReturnType<typeof addLeadByHand>) => boolean }) {
  const blank = { name: "", need: "", how: manualSources[0] as string, assignee: "settings", followUpOn: "" };
  const [lead, setLead] = useState(blank);
  const set = (change: Partial<typeof blank>) => setLead((current) => ({ ...current, ...change }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { assignee, ...rest } = lead;
    const added = onAdd((current) => addLeadByHand(current, { ...rest, ...(assignee === "settings" ? {} : { assignee }) }, new Date()));
    if (added) setLead(blank);
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="add-lead-title">
      <h3 id="add-lead-title">Add a lead</h3>
      <p className="anc-field-help">For phone calls, walk-ins and referrals.</p>
      <div className="anc-field-row">
        <div>
          <label htmlFor="lead-name">Name</label>
          <input
            id="lead-name"
            value={lead.name}
            onChange={(event) => set({ name: event.target.value })}
            maxLength={60}
            required
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="lead-how">How they got in touch</label>
          <select id="lead-how" value={lead.how} onChange={(event) => set({ how: event.target.value })}>
            {manualSources.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
      </div>
      <label htmlFor="lead-need">What they want</label>
      <input id="lead-need" value={lead.need} onChange={(event) => set({ need: event.target.value })} maxLength={300} autoComplete="off" />
      <div className="anc-field-row">
        <div>
          <label htmlFor="lead-assignee">Assigned to</label>
          <select id="lead-assignee" value={lead.assignee} onChange={(event) => set({ assignee: event.target.value })}>
            <option value="settings">As in Lead settings</option>
            <option value="">Nobody yet</option>
            <TeamOptions data={data} />
          </select>
        </div>
        <div>
          <label htmlFor="lead-date">Follow-up date (optional)</label>
          <input id="lead-date" type="date" value={lead.followUpOn} onChange={(event) => set({ followUpOn: event.target.value })} />
        </div>
      </div>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Add the lead
        </button>
      </div>
    </form>
  );
}

/** Plays each way a lead comes in, so visitors can watch one land on the board. */
function TryLead({ data, update, go }: ViewProps) {
  const [way, setWay] = useState<LeadWay>("keyword");
  const [contactId, setContactId] = useState(data.contacts[6]?.id ?? data.contacts[0]?.id ?? "");
  const [leadId, setLeadId] = useState("");
  const { act, feedback } = useAct(update);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let id = "";
    act((current) => {
      const result = leadArrives(current, way, contactId, new Date());
      id = result.leadId;
      return result;
    });
    setLeadId(id);
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="try-lead-title">
      <h3 id="try-lead-title">See a lead come in</h3>
      <p className="anc-field-help">Pick a customer and what they do. The lead lands on the board above.</p>
      <div className="anc-field-row">
        <div>
          <label htmlFor="try-lead-contact">Customer</label>
          <select id="try-lead-contact" value={contactId} onChange={(event) => setContactId(event.target.value)}>
            {data.contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="try-lead-way">What they do</label>
          <select id="try-lead-way" value={way} onChange={(event) => setWay(event.target.value as LeadWay)}>
            {Object.entries(leadWays).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Send it
        </button>
        {leadId && leadById(data, leadId) && (
          <button type="button" className={ghost} onClick={() => go("leads", leadId)}>
            Open the lead
          </button>
        )}
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One lead: its stage, person and follow-up, where it came from, and its notes and history. */
function LeadPage({ lead, data, update, go, headingRef }: HeadProps & { lead: Lead }) {
  const { act, feedback } = useAct(update);
  const [stage, setStage] = useState<LeadStage>(lead.stage);
  const [reason, setReason] = useState(lead.lostReason);
  const [assignee, setAssignee] = useState(lead.assignee);
  const [date, setDate] = useState(lead.followUpOn);
  const [about, setAbout] = useState(lead.followUpNote);
  const [note, setNote] = useState("");
  const name = leadName(data, lead);
  const names = data.leadSettings.stageNames;
  const open = isOpenStage(stage);

  const onSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const now = new Date();
    act((current) => {
      const moved = moveLead(current, lead.id, stage, reason, now);
      if (moved.error) return moved;
      let next = assignLead(moved.data, lead.id, assignee, now);
      if (open && (date !== lead.followUpOn || about.trim() !== lead.followUpNote)) {
        const set = setFollowUp(next, lead.id, date, about, now);
        if (set.error) return { data: current, error: set.error };
        next = set.data;
      }
      return { data: next, note: "Saved." };
    });
    if (!open) {
      setDate("");
      setAbout("");
    }
  };

  const onNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => addLeadNote(current, lead.id, note, new Date()));
    setNote("");
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title={name}
        text={`${leadSourceNames[lead.source]}: ${lead.sourceDetail}. Came in ${when(lead.createdAt)}.`}
        actions={
          <>
            <ChatButton lead={lead} data={data} go={go} label="Open chat" />
            <button type="button" className={ghost} onClick={() => go("leads")}>
              All leads
            </button>
          </>
        }
      />
      <div className="anc-social-pair">
        <form className="anc-sample anc-fields" onSubmit={onSave} aria-labelledby="lead-work">
          <h3 id="lead-work">Lead</h3>
          <label htmlFor="lead-stage">Stage</label>
          <select id="lead-stage" value={stage} onChange={(event) => setStage(event.target.value as LeadStage)}>
            {leadStages.map((item) => (
              <option key={item} value={item}>
                {names[item]}
              </option>
            ))}
          </select>
          {stage === "lost" && (
            <>
              <label htmlFor="lead-reason">Why was it lost?</label>
              <input
                id="lead-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={120}
                required
                placeholder="Chose someone else, too far, no reply"
              />
            </>
          )}
          <label htmlFor="lead-person">Assigned to</label>
          <select id="lead-person" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
            <option value="">Nobody yet</option>
            <TeamOptions data={data} />
          </select>
          {open && (
            <div className="anc-field-row">
              <div>
                <label htmlFor="lead-follow-up">Follow-up date</label>
                <input id="lead-follow-up" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </div>
              <div>
                <label htmlFor="lead-about">Follow up about</label>
                <input
                  id="lead-about"
                  value={about}
                  onChange={(event) => setAbout(event.target.value)}
                  maxLength={120}
                  autoComplete="off"
                />
              </div>
            </div>
          )}
          <div className="anc-form-actions">
            <button type="submit" className="anc-button anc-button-small">
              Save
            </button>
          </div>
          <Feedback feedback={feedback} />
        </form>
        <div className="anc-social-side">
          <section className="anc-sample" aria-labelledby="lead-about-title">
            <h3 id="lead-about-title">Where they came from</h3>
            <dl className="anc-key-list">
              {lead.channel && (
                <div>
                  <dt>Channel</dt>
                  <dd>{channelNames[lead.channel]}</dd>
                </div>
              )}
              <div>
                <dt>Source</dt>
                <dd>{lead.sourceDetail || leadSourceNames[lead.source]}</dd>
              </div>
              {Object.keys(lead.answers).length > 0
                ? Object.entries(lead.answers).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))
                : lead.need && (
                    <div>
                      <dt>What they want</dt>
                      <dd>{lead.need}</dd>
                    </div>
                  )}
              {lead.enquiries > 1 && (
                <div>
                  <dt>Asked</dt>
                  <dd>{lead.enquiries} times</dd>
                </div>
              )}
            </dl>
          </section>
          <section className="anc-sample" aria-labelledby="lead-history">
            <h3 id="lead-history">Notes and history</h3>
            <form className="anc-fields" onSubmit={onNote}>
              <label htmlFor="lead-note">Note</label>
              <textarea id="lead-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} maxLength={400} required />
              <div className="anc-form-actions">
                <button type="submit" className={ghost}>
                  Add note
                </button>
              </div>
            </form>
            <ol className="anc-rows" aria-label={`History of ${name}`}>
              {lead.history.map((event) => (
                <li key={event.id}>
                  <div>
                    <span>{event.text}</span>
                    <time className="anc-lead-meta" dateTime={event.at}>
                      {when(event.at)}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <div>
            <button
              type="button"
              className={ghost}
              onClick={() => {
                update((current) => deleteLead(current, lead.id, new Date()));
                go("leads");
              }}
            >
              Delete this lead
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Leads({ data, update, go, openId, headingRef }: HeadProps) {
  const [view, setView] = useState<"board" | "list">("board");
  const [filter, setFilter] = useState<LeadFilter>({ search: "", stage: "", source: "", person: "" });
  const { act, feedback } = useAct(update);
  const lead = openId ? leadById(data, openId) : null;
  if (lead) return <LeadPage lead={lead} data={data} update={update} go={go} headingRef={headingRef} />;

  const set = (change: Partial<LeadFilter>) => setFilter((current) => ({ ...current, ...change }));
  const counts = leadCounts(data, new Date());
  const leads = findLeads(data, filter);
  const names = data.leadSettings.stageNames;
  const stages = filter.stage ? [filter.stage] : leadStages;

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Leads"
        text="Everyone who asked about something on WhatsApp, Instagram or Facebook, and the ones you add."
        actions={
          <>
            <a className="anc-button anc-button-small" href="#add-lead-title">
              <Plus size={16} aria-hidden="true" />
              Add a lead
            </a>
            <button type="button" className={ghost} onClick={() => download(leadsCsv(data, channelNames), "leads.csv")}>
              <Download size={16} aria-hidden="true" />
              Download CSV
            </button>
          </>
        }
      />
      <Stats
        label="Lead counts"
        items={[
          ["New this week", counts.newThisWeek],
          ["Follow-ups due", counts.due],
          ["Won this month", counts.wonThisMonth]
        ]}
      />
      <Filters
        label="Show leads as"
        value={view}
        onChange={setView}
        options={[
          ["board", "Board"],
          ["list", "List"]
        ]}
      />
      <div className="anc-fields anc-field-row">
        <div>
          <label htmlFor="lead-search">Search leads</label>
          <input
            id="lead-search"
            type="search"
            value={filter.search}
            onChange={(event) => set({ search: event.target.value })}
            placeholder="Name or need"
          />
        </div>
        <div>
          <label htmlFor="lead-stage-filter">Stage</label>
          <select
            id="lead-stage-filter"
            value={filter.stage}
            onChange={(event) => set({ stage: event.target.value as LeadFilter["stage"] })}
          >
            <option value="">Every stage</option>
            {leadStages.map((stage) => (
              <option key={stage} value={stage}>
                {names[stage]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lead-source-filter">Source</label>
          <select
            id="lead-source-filter"
            value={filter.source}
            onChange={(event) => set({ source: event.target.value as LeadFilter["source"] })}
          >
            <option value="">Every source</option>
            {leadSources.map((source) => (
              <option key={source} value={source}>
                {leadSourceNames[source]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lead-person-filter">Assigned to</label>
          <select id="lead-person-filter" value={filter.person} onChange={(event) => set({ person: event.target.value })}>
            <option value="">Everyone</option>
            <option value="nobody">Nobody yet</option>
            <TeamOptions data={data} />
          </select>
        </div>
      </div>
      <Feedback feedback={feedback} />
      {leads.length === 0 ? (
        <p className="anc-sample-empty">{data.leads.length === 0 ? "No leads yet. Add one below." : "No leads match."}</p>
      ) : view === "list" ? (
        <LeadTable leads={leads} data={data} go={go} />
      ) : (
        <div className="anc-board">
          {stages.map((stage) => {
            const items = leads.filter((item) => item.stage === stage);
            return (
              <section key={stage} className="anc-column" aria-labelledby={`stage-${stage}`}>
                <h3 id={`stage-${stage}`}>
                  {names[stage]} <span>{items.length}</span>
                </h3>
                {items.length === 0 ? (
                  <p className="anc-column-empty">None</p>
                ) : (
                  <ul>
                    {items.map((item) => (
                      <LeadCard
                        key={item.id}
                        lead={item}
                        data={data}
                        go={go}
                        onMove={(next) => act((current) => moveLead(current, item.id, next, "", new Date()))}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      <TryLead data={data} update={update} go={go} />
      <AddLead data={data} onAdd={(change) => !act(change)?.error} />
    </div>
  );
}

export function FollowUps({ data, update, go, headingRef }: HeadProps) {
  const [person, setPerson] = useState("");
  const { act, feedback } = useAct(update);
  const today = dateString(new Date());
  const due = data.leads
    .filter((lead) => lead.followUpOn && (!person || lead.assignee === person))
    .sort((a, b) => a.followUpOn.localeCompare(b.followUpOn));
  const groups = [
    ["overdue", "Overdue", "Nothing overdue."],
    ["today", "Today", "Nothing for today."],
    ["upcoming", "Upcoming", "Nothing coming up."]
  ] as const;

  return (
    <div className="anc-social-view">
      <ViewHead headingRef={headingRef} title="Follow-ups" text="Leads with a follow-up date, the longest overdue first." />
      <Filters
        label="Show follow-ups for"
        value={person}
        onChange={setPerson}
        options={[["", "Everyone"], ...data.team.map((member): [string, string] => [member.id, member.name])]}
      />
      <Feedback feedback={feedback} />
      {groups.map(([state, title, empty]) => {
        const items = due.filter((lead) => followUpState(lead.followUpOn, today) === state);
        return (
          <section key={state} className="anc-sample" aria-labelledby={`follow-${state}`}>
            <h3 id={`follow-${state}`}>
              {title} ({items.length})
            </h3>
            {items.length === 0 ? (
              <p className="anc-sample-empty">{empty}</p>
            ) : (
              <ul className="anc-rows">
                {items.map((lead) => {
                  const name = leadName(data, lead);
                  const move = (days: number) =>
                    act((current) => setFollowUp(current, lead.id, days ? addDays(today, days) : "", lead.followUpNote, new Date()));
                  return (
                    <li key={lead.id}>
                      <div>
                        <strong>{name}</strong>
                        <span>{lead.followUpNote || lead.need}</span>
                        <span>
                          {data.leadSettings.stageNames[lead.stage]}, {memberName(data, lead.assignee) || "nobody yet"}
                        </span>
                      </div>
                      <Pill tone={state === "overdue" ? "red" : state === "today" ? "ink" : "plain"}>{dayLabel(lead.followUpOn)}</Pill>
                      <span className="anc-row-actions">
                        <button type="button" className={ghost} onClick={() => go("leads", lead.id)}>
                          Open<span className="visually-hidden"> {name}</span>
                        </button>
                        <button type="button" className={ghost} onClick={() => move(0)}>
                          Done<span className="visually-hidden">: {name}</span>
                        </button>
                        <button type="button" className={ghost} onClick={() => move(1)}>
                          Tomorrow<span className="visually-hidden">: {name}</span>
                        </button>
                        <button type="button" className={ghost} onClick={() => move(7)}>
                          In a week<span className="visually-hidden">: {name}</span>
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
