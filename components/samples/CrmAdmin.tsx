"use client";

import { type FormEvent, useState } from "react";
import { ResetButton, SampleState, Tabs, useSavedNote } from "@/components/samples/SampleUi";
import { crmStore, useSampleData } from "@/components/samples/useSampleData";
import { shortDateTime } from "@/lib/samples/common";
import { addMember, type CrmData, removeMember, type StageId, stageIds, updateSettings } from "@/lib/samples/crm";

type Update = (change: (data: CrmData) => CrmData) => void;

function Settings({ data, update }: { data: CrmData; update: Update }) {
  const saved = useSavedNote();
  const [stageNames, setStageNames] = useState<Record<StageId, string>>({ ...data.settings.stageNames });
  const [sources, setSources] = useState(data.settings.sources.join("\n"));
  const [reminderDays, setReminderDays] = useState(String(data.settings.reminderDays));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) =>
      updateSettings(current, { stageNames, sources: sources.split("\n"), reminderDays: Number(reminderDays) }, new Date())
    );
    saved.show();
  };

  return (
    <form className="anc-sample anc-fields anc-settings-form" onSubmit={onSubmit}>
      <fieldset>
        <legend>Stage names</legend>
        {stageIds.map((id) => (
          <div key={id} className="anc-inline-field">
            <label htmlFor={`stage-name-${id}`}>Stage {stageIds.indexOf(id) + 1}</label>
            <input
              id={`stage-name-${id}`}
              value={stageNames[id]}
              onChange={(event) => setStageNames((current) => ({ ...current, [id]: event.target.value }))}
              maxLength={30}
              required
            />
          </div>
        ))}
      </fieldset>
      <label htmlFor="sources">Lead sources, one per line</label>
      <textarea id="sources" value={sources} onChange={(event) => setSources(event.target.value)} rows={3} />
      <label htmlFor="reminder-days">Default follow-up after (days)</label>
      <input
        id="reminder-days"
        type="number"
        min={0}
        max={30}
        inputMode="numeric"
        value={reminderDays}
        onChange={(event) => setReminderDays(event.target.value)}
        required
      />
      <p className="anc-field-help">New leads and leads moved to the second stage get a follow-up this many days ahead.</p>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save settings
        </button>
        {saved.note}
      </div>
    </form>
  );
}

function Team({ data, update }: { data: CrmData; update: Update }) {
  const added = useSavedNote();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => addMember(current, name, role, new Date()));
    setName("");
    setRole("");
    added.show("Team member added.");
  };

  return (
    <div className="anc-admin-columns">
      <div>
        {data.team.length === 0 ? (
          <p className="anc-sample-empty">No team members. Leads stay unassigned until you add one.</p>
        ) : (
          <ul className="anc-rows" aria-label="Team members">
            {data.team.map((member) => {
              const open = data.leads.filter((lead) => lead.assignee === member.id && lead.stage !== "won" && lead.stage !== "lost").length;
              return (
                <li key={member.id}>
                  <div>
                    <strong>{member.name}</strong>
                    <span>
                      {member.role || "No role set"}. {open} open {open === 1 ? "lead" : "leads"}.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="anc-button anc-button-small anc-button-ghost"
                    onClick={() => update((current) => removeMember(current, member.id, new Date()))}
                    aria-label={`Remove ${member.name}`}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <form className="anc-sample anc-fields" onSubmit={onAdd} aria-labelledby="add-member-title">
        <h2 id="add-member-title">Add a team member</h2>
        <label htmlFor="member-name">Name</label>
        <input
          id="member-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={`Team member ${data.team.length + 1}`}
          maxLength={40}
        />
        <label htmlFor="member-role">Role</label>
        <input id="member-role" value={role} onChange={(event) => setRole(event.target.value)} placeholder="Home repairs" maxLength={40} />
        <div className="anc-form-actions">
          <button type="submit" className="anc-button anc-button-small">
            Add member
          </button>
          {added.note}
        </div>
      </form>
    </div>
  );
}

function Activity({ data }: { data: CrmData }) {
  if (data.activity.length === 0) return <p className="anc-sample-empty">No activity yet. Changes on the board show here.</p>;
  return (
    <ol className="anc-rows anc-activity" aria-label="Activity log">
      {data.activity.map((item) => (
        <li key={item.id}>
          <time dateTime={item.at}>{shortDateTime(item.at)}</time>
          <span>{item.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** The sample admin for the lead pipeline: settings, team members and the activity log. */
export function CrmAdmin() {
  const { data, status, update, reset } = useSampleData(crmStore);
  return (
    <SampleState status={status}>
      {data && (
        <>
          <Tabs
            label="Lead pipeline admin"
            tabs={[
              { id: "settings", label: "Settings", content: <Settings data={data} update={update} /> },
              { id: "team", label: "Team", content: <Team data={data} update={update} /> },
              { id: "activity", label: "Activity", content: <Activity data={data} /> }
            ]}
          />
          <div className="anc-sample-foot">
            <ResetButton onReset={reset} />
          </div>
        </>
      )}
    </SampleState>
  );
}
