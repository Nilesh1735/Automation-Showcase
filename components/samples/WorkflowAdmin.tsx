"use client";

import { type FormEvent, useState } from "react";
import { ResetButton, SampleState, Tabs, useSavedNote } from "@/components/samples/SampleUi";
import { crmStore, useSampleData, workflowStore } from "@/components/samples/useSampleData";
import { shortDateTime, zones } from "@/lib/samples/common";
import { type CrmData, leadLabel } from "@/lib/samples/crm";
import { cleanRules, urgencyLabel, type WorkflowData, type WorkflowRules } from "@/lib/samples/workflow";

type Update = (change: (data: WorkflowData) => WorkflowData) => void;

function Rules({ data, crm, update }: { data: WorkflowData; crm: CrmData; update: Update }) {
  const saved = useSavedNote();
  const [rules, setRules] = useState<WorkflowRules>(data.rules);
  const set = (change: Partial<WorkflowRules>) => setRules((current) => ({ ...current, ...change }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = cleanRules(rules);
    update((current) => ({ ...current, rules: next }));
    setRules(next);
    saved.show();
  };

  return (
    <form className="anc-sample anc-fields anc-settings-form" onSubmit={onSubmit}>
      <fieldset className="anc-choice">
        <legend>Qualification: areas served</legend>
        {zones.map((zone) => (
          <label key={zone}>
            <input
              type="checkbox"
              checked={rules.servedAreas.includes(zone)}
              onChange={(event) =>
                set({
                  servedAreas: event.target.checked ? [...rules.servedAreas, zone] : rules.servedAreas.filter((item) => item !== zone)
                })
              }
            />
            {zone}
          </label>
        ))}
      </fieldset>
      <p className="anc-field-help">Enquiries from other areas get a polite reply and aren&apos;t added to the CRM.</p>
      <fieldset>
        <legend>Follow-up delay</legend>
        <div className="anc-inline-field">
          <label htmlFor="urgent-hours">Needed today: call back within (hours)</label>
          <input
            id="urgent-hours"
            type="number"
            min={1}
            max={24}
            inputMode="numeric"
            value={rules.urgentCallbackHours}
            onChange={(event) => set({ urgentCallbackHours: Number(event.target.value) })}
          />
        </div>
        <div className="anc-inline-field">
          <label htmlFor="week-days">Needed this week: follow up after (days)</label>
          <input
            id="week-days"
            type="number"
            min={0}
            max={14}
            inputMode="numeric"
            value={rules.followUpDays}
            onChange={(event) => set({ followUpDays: Number(event.target.value) })}
          />
        </div>
        <div className="anc-inline-field">
          <label htmlFor="asking-days">Just asking: follow up after (days)</label>
          <input
            id="asking-days"
            type="number"
            min={0}
            max={30}
            inputMode="numeric"
            value={rules.slowFollowUpDays}
            onChange={(event) => set({ slowFollowUpDays: Number(event.target.value) })}
          />
        </div>
      </fieldset>
      <fieldset>
        <legend>Assignment: who picks up each area</legend>
        {zones.map((zone) => (
          <div key={zone} className="anc-inline-field">
            <label htmlFor={`assign-${zone.replace(/\s+/g, "-").toLowerCase()}`}>{zone}</label>
            <select
              id={`assign-${zone.replace(/\s+/g, "-").toLowerCase()}`}
              value={rules.assignByArea[zone] ?? ""}
              onChange={(event) => set({ assignByArea: { ...rules.assignByArea, [zone]: event.target.value } })}
            >
              <option value="">Nobody</option>
              {crm.team.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>
        ))}
      </fieldset>
      <p className="anc-field-help">Team members come from the lead pipeline&apos;s admin.</p>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save rules
        </button>
        {saved.note}
      </div>
    </form>
  );
}

function History({ data }: { data: WorkflowData }) {
  if (data.runs.length === 0) return <p className="anc-sample-empty">No runs yet. Enquiries sent on the sample show here.</p>;
  return (
    <ol className="anc-rows anc-history" aria-label="Run history">
      {data.runs.map((run) => (
        <li key={run.id}>
          <details>
            <summary>
              <time dateTime={run.at}>{shortDateTime(run.at)}</time>
              <span>
                {run.enquiry.need}, {run.enquiry.area}, needed {urgencyLabel(run.enquiry.urgency).toLowerCase()}
              </span>
              <span className={`anc-pill${run.outcome === "declined" ? " is-red" : ""}`}>
                {run.outcome === "added" && run.leadNumber !== null ? `Added as ${leadLabel(run.leadNumber)}` : "Stopped at the area check"}
              </span>
            </summary>
            <ol className="anc-log">
              {run.steps.map((step) => (
                <li key={step.id}>
                  <span>
                    {step.title}: {step.detail}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </li>
      ))}
    </ol>
  );
}

/** The sample admin for the enquiry workflow: the rules and the run history. */
export function WorkflowAdmin() {
  const workflow = useSampleData(workflowStore);
  const crm = useSampleData(crmStore);
  const status =
    workflow.status === "loading" || crm.status === "loading"
      ? "loading"
      : workflow.status === "unsaved" || crm.status === "unsaved"
        ? "unsaved"
        : "ready";
  return (
    <SampleState status={status}>
      {workflow.data && crm.data && (
        <>
          <Tabs
            label="Enquiry workflow admin"
            tabs={[
              { id: "rules", label: "Rules", content: <Rules data={workflow.data} crm={crm.data} update={workflow.update} /> },
              { id: "history", label: "Run history", content: <History data={workflow.data} /> }
            ]}
          />
          <div className="anc-sample-foot">
            <ResetButton onReset={workflow.reset} label="Reset the rules and history" />
          </div>
        </>
      )}
    </SampleState>
  );
}
