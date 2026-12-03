"use client";

import { type FormEvent, useState } from "react";
import { ResetButton, SampleState, useSavedNote } from "@/components/samples/SampleUi";
import { crmStore, useSampleData } from "@/components/samples/useSampleData";
import { dateString, shortDate, zones } from "@/lib/samples/common";
import {
  addLead,
  type CrmData,
  completeFollowUp,
  type FollowUpStatus,
  followUpStatus,
  type Lead,
  leadLabel,
  memberName,
  moveLead,
  nextStage,
  pendingFollowUps,
  previousStage,
  stageIds
} from "@/lib/samples/crm";

const statusText: Record<FollowUpStatus, string> = { overdue: "Overdue", today: "Due today", upcoming: "Upcoming", done: "Done", none: "" };

function FollowUpPill({ status, due }: { status: FollowUpStatus; due?: string }) {
  if (status === "none") return null;
  const text = status === "upcoming" && due ? `Due ${shortDate(due)}` : statusText[status];
  return <span className={`anc-pill${status === "overdue" ? " is-red" : status === "today" ? " is-ink" : ""}`}>{text}</span>;
}

function LeadCard({
  lead,
  data,
  today,
  update
}: {
  lead: Lead;
  data: CrmData;
  today: string;
  update: (change: (data: CrmData) => CrmData) => void;
}) {
  const names = data.settings.stageNames;
  const next = nextStage(lead.stage);
  const back = previousStage(lead.stage);
  const status = followUpStatus(lead, today);
  const label = leadLabel(lead.number);
  const move = (stage: (typeof stageIds)[number]) => update((current) => moveLead(current, lead.id, stage, new Date()));
  const assignee = memberName(data, lead.assignee);
  return (
    <li className="anc-lead-card">
      <h3>
        {label} <span>{lead.name}</span>
      </h3>
      <p>
        {lead.need}, {lead.area}
      </p>
      <div className="anc-lead-tags">
        <span className="anc-pill">{lead.source}</span>
        <FollowUpPill status={status} due={lead.followUp?.due} />
      </div>
      {assignee && <p className="anc-lead-meta">With {assignee}</p>}
      <div className="anc-lead-actions">
        {next && (
          <button type="button" className="anc-button anc-button-small" onClick={() => move(next)}>
            Move to {names[next]}
            <span className="visually-hidden"> ({label})</span>
          </button>
        )}
        {back && (
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => move(back)}>
            {lead.stage === "lost" ? "Reopen" : "Back"}
            <span className="visually-hidden">
              {" "}
              ({label} to {names[back]})
            </span>
          </button>
        )}
        {lead.stage !== "won" && lead.stage !== "lost" && (
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => move("lost")}>
            Mark {names.lost.toLowerCase()}
            <span className="visually-hidden"> ({label})</span>
          </button>
        )}
      </div>
    </li>
  );
}

function AddLeadForm({ data, update }: { data: CrmData; update: (change: (data: CrmData) => CrmData) => void }) {
  const added = useSavedNote();
  const [name, setName] = useState("");
  const [need, setNeed] = useState("");
  const [area, setArea] = useState<string>(zones[0]);
  const [source, setSource] = useState(data.settings.sources[0] ?? "Website form");
  const [days, setDays] = useState(String(data.settings.reminderDays));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let number = 0;
    update((current) => {
      const result = addLead(current, { name, need, area, source, followUpDays: Math.max(0, Math.min(30, Number(days) || 0)) }, new Date());
      number = result.lead.number;
      return result.data;
    });
    setName("");
    setNeed("");
    added.show(`${leadLabel(number)} added to ${data.settings.stageNames.new}.`);
  };

  return (
    <form className="anc-sample anc-fields anc-add-lead" onSubmit={onSubmit} aria-labelledby="add-lead-title">
      <h2 id="add-lead-title">Add a lead</h2>
      <div className="anc-field-row">
        <div>
          <label htmlFor="lead-name">Name</label>
          <input
            id="lead-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={`Customer ${data.nextNumber}`}
            maxLength={60}
          />
        </div>
        <div>
          <label htmlFor="lead-need">What they need</label>
          <input
            id="lead-need"
            value={need}
            onChange={(event) => setNeed(event.target.value)}
            placeholder="AC service"
            maxLength={80}
            required
          />
        </div>
        <div>
          <label htmlFor="lead-area">Area</label>
          <select id="lead-area" value={area} onChange={(event) => setArea(event.target.value)}>
            {zones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lead-source">Source</label>
          <select id="lead-source" value={source} onChange={(event) => setSource(event.target.value)}>
            {data.settings.sources.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lead-days">Follow up in (days)</label>
          <input
            id="lead-days"
            type="number"
            min={0}
            max={30}
            inputMode="numeric"
            value={days}
            onChange={(event) => setDays(event.target.value)}
          />
        </div>
      </div>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Add lead
        </button>
        {added.note}
      </div>
    </form>
  );
}

function FollowUps({ data, today, update }: { data: CrmData; today: string; update: (change: (data: CrmData) => CrmData) => void }) {
  const items = pendingFollowUps(data, today);
  const overdue = items.filter((item) => item.status === "overdue").length;
  const dueToday = items.filter((item) => item.status === "today").length;
  return (
    <section className="anc-sample anc-followups" aria-labelledby="followups-title">
      <div className="anc-followups-head">
        <h2 id="followups-title">Follow-ups</h2>
        <p>
          {overdue} overdue, {dueToday} due today
        </p>
      </div>
      {items.length === 0 ? (
        <p className="anc-sample-empty">Nothing to follow up. New leads get a reminder automatically.</p>
      ) : (
        <ul className="anc-followup-list">
          {items.map(({ lead, status }) => (
            <li key={lead.id}>
              <div>
                <strong>
                  {leadLabel(lead.number)}, {lead.name}
                </strong>
                <span>{lead.followUp?.note}</span>
              </div>
              <FollowUpPill status={status} due={lead.followUp?.due} />
              <button
                type="button"
                className="anc-button anc-button-small anc-button-ghost"
                onClick={() => update((current) => completeFollowUp(current, lead.id, new Date()))}
              >
                Mark done
                <span className="visually-hidden"> (follow-up for {leadLabel(lead.number)})</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The visitor side of the lead pipeline: the board, the follow-ups and a form to add a lead. */
export function CrmSample() {
  const { data, status, update, reset } = useSampleData(crmStore);
  const today = dateString(new Date());
  return (
    <SampleState status={status}>
      {data && (
        <div className="anc-crm">
          <div className="anc-board">
            {stageIds.map((stage) => {
              const leads = data.leads.filter((lead) => lead.stage === stage);
              return (
                <section key={stage} className="anc-column" aria-labelledby={`stage-${stage}`}>
                  <h2 id={`stage-${stage}`}>
                    {data.settings.stageNames[stage]} <span>{leads.length}</span>
                  </h2>
                  {leads.length === 0 ? (
                    <p className="anc-column-empty">No leads here.</p>
                  ) : (
                    <ul>
                      {leads.map((lead) => (
                        <LeadCard key={lead.id} lead={lead} data={data} today={today} update={update} />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
          <div className="anc-crm-lower">
            <FollowUps data={data} today={today} update={update} />
            <AddLeadForm data={data} update={update} />
          </div>
          <div className="anc-sample-foot">
            <ResetButton onReset={reset} />
          </div>
        </div>
      )}
    </SampleState>
  );
}
