"use client";

import { type FormEvent, useState } from "react";
import { ResetButton, SampleState, Tabs, useSavedNote } from "@/components/samples/SampleUi";
import { socialStore, useSampleData } from "@/components/samples/useSampleData";
import { shortDateTime } from "@/lib/samples/common";
import { addMember, addSavedReply, channelNames, removeMember, removeSavedReply, type SocialData } from "@/lib/samples/social";
import { isOpenStage } from "@/lib/samples/social-leads";

type Update = (change: (data: SocialData) => SocialData) => void;

const areaNames = { ...channelNames, leads: "Leads", posting: "Posting", team: "Team" } as const;

function Team({ data, update }: { data: SocialData; update: Update }) {
  const added = useSavedNote();
  const [name, setName] = useState("");

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => addMember(current, name, new Date()));
    setName("");
    added.show("Team member added.");
  };

  return (
    <div className="anc-admin-columns">
      <div>
        {data.team.length === 0 ? (
          <p className="anc-sample-empty">No team members. Chats and leads stay unassigned until you add one.</p>
        ) : (
          <ul className="anc-rows" aria-label="Team members">
            {data.team.map((member) => {
              const open = data.conversations.filter((item) => item.assignee === member.id && item.status !== "resolved").length;
              const leads = data.leads.filter((item) => item.assignee === member.id && isOpenStage(item.stage)).length;
              return (
                <li key={member.id}>
                  <div>
                    <strong>{member.name}</strong>
                    <span>
                      {open} open {open === 1 ? "chat" : "chats"}, {leads} open {leads === 1 ? "lead" : "leads"}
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
      <form className="anc-sample anc-fields" onSubmit={onAdd} aria-labelledby="add-agent-title">
        <h2 id="add-agent-title">Add a team member</h2>
        <label htmlFor="agent-name">Name</label>
        <input
          id="agent-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={`Team member ${data.team.length + 1}`}
          maxLength={40}
        />
        <p className="anc-field-help">Team members can be picked under Handled by in each chat and Assigned to on each lead.</p>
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

function SavedReplies({ data, update }: { data: SocialData; update: Update }) {
  const added = useSavedNote();
  const [text, setText] = useState("");

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => addSavedReply(current, text, new Date()));
    setText("");
    added.show("Saved reply added.");
  };

  return (
    <div className="anc-admin-columns">
      <div>
        {data.savedReplies.length === 0 ? (
          <p className="anc-sample-empty">No saved replies. Add one and it shows under every chat.</p>
        ) : (
          <ul className="anc-rows" aria-label="Saved replies">
            {data.savedReplies.map((reply, index) => (
              <li key={reply}>
                <div>
                  <span>{reply}</span>
                </div>
                <button
                  type="button"
                  className="anc-button anc-button-small anc-button-ghost"
                  onClick={() => update((current) => removeSavedReply(current, index, new Date()))}
                  aria-label={`Remove the saved reply: ${reply}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form className="anc-sample anc-fields" onSubmit={onAdd} aria-labelledby="add-reply-title">
        <h2 id="add-reply-title">Add a saved reply</h2>
        <label htmlFor="saved-reply">Reply</label>
        <textarea id="saved-reply" value={text} onChange={(event) => setText(event.target.value)} rows={3} maxLength={200} required />
        <p className="anc-field-help">Saved replies show as buttons under each chat, ready to send.</p>
        <div className="anc-form-actions">
          <button type="submit" className="anc-button anc-button-small">
            Add reply
          </button>
          {added.note}
        </div>
      </form>
    </div>
  );
}

function Activity({ data }: { data: SocialData }) {
  if (data.log.length === 0) return <p className="anc-sample-empty">No activity yet. Sends, rules and posts show here.</p>;
  return (
    <ol className="anc-rows anc-activity" aria-label="Activity log">
      {data.log.map((entry) => (
        <li key={entry.id}>
          <time dateTime={entry.at}>{shortDateTime(entry.at)}</time>
          <span>
            {areaNames[entry.area]}
            {entry.level === "error" ? ", problem" : ""}: {entry.text}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The sample admin for the social inbox: the team, saved replies and the activity log. */
export function SocialAdmin() {
  const { data, status, update, reset } = useSampleData(socialStore);
  return (
    <SampleState status={status}>
      {data && (
        <>
          <Tabs
            label="SyncNine admin"
            tabs={[
              { id: "team", label: "Team", content: <Team data={data} update={update} /> },
              { id: "replies", label: "Saved replies", content: <SavedReplies data={data} update={update} /> },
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
