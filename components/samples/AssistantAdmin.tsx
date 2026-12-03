"use client";

import { type FormEvent, useState } from "react";
import { ResetButton, SampleState, Tabs, useSavedNote } from "@/components/samples/SampleUi";
import { assistantStore, useSampleData } from "@/components/samples/useSampleData";
import { type AssistantData, type Faq, parsePhrases, sendTeamReply } from "@/lib/samples/assistant";
import { cleanText, makeId, shortDateTime } from "@/lib/samples/common";

const speaker = { visitor: "Customer", assistant: "Assistant", team: "Team" } as const;

function Inbox({ data, update }: { data: AssistantData; update: (change: (data: AssistantData) => AssistantData) => void }) {
  const [selected, setSelected] = useState(data.chats[0]?.id ?? "");
  const [reply, setReply] = useState("");
  const chat = data.chats.find((item) => item.id === selected) ?? data.chats[0];
  const handedOver = data.chats.filter((item) => item.status === "team").length;

  if (!chat) {
    return <p className="anc-sample-empty">No chats yet. Chats from the assistant show here.</p>;
  }

  const onReply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => sendTeamReply(current, chat.id, reply, new Date()));
    setReply("");
  };

  return (
    <>
      <p className="anc-admin-summary">
        {data.chats.length} chats, {handedOver} with the team.
      </p>
      <div className="anc-inbox">
        <ul className="anc-inbox-list" aria-label="Chats">
          {data.chats.map((item) => {
            const last = item.messages.at(-1);
            return (
              <li key={item.id}>
                <button type="button" aria-pressed={item.id === chat.id} onClick={() => setSelected(item.id)}>
                  <span className="anc-inbox-row">
                    <strong>{item.customer}</strong>
                    {item.status === "team" && <span className="anc-pill is-red">With the team</span>}
                  </span>
                  <span className="anc-inbox-preview">{last?.text ?? ""}</span>
                  <span className="anc-inbox-time">{shortDateTime(item.updatedAt)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <section className="anc-sample anc-inbox-chat" aria-labelledby="inbox-chat-title">
          <div className="anc-chat-head">
            <h2 id="inbox-chat-title">{chat.customer}</h2>
            <span className={`anc-pill${chat.status === "team" ? " is-red" : ""}`}>
              {chat.status === "team" ? "With the team" : "Answered by the assistant"}
            </span>
          </div>
          <ol className="anc-chat-log is-static" aria-label={`Messages with ${chat.customer}`}>
            {chat.messages.map((message) => (
              <li key={message.id} className={`anc-msg is-${message.from === "visitor" ? "visitor" : message.from}`}>
                <span className="anc-msg-who">
                  {speaker[message.from]}
                  <span className="visually-hidden">:</span>
                </span>
                {message.text}
                <time dateTime={message.at}>{shortDateTime(message.at)}</time>
              </li>
            ))}
          </ol>
          <form className="anc-chat-form" onSubmit={onReply}>
            <label className="visually-hidden" htmlFor="team-reply">
              Reply as the team
            </label>
            <input
              id="team-reply"
              value={reply}
              onChange={(event) => setReply(event.target.value)}
              placeholder="Reply as the team"
              maxLength={400}
            />
            <button type="submit" className="anc-button" disabled={!reply.trim()}>
              Reply
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

function FaqEditor({ faq, onSave, onDelete }: { faq: Faq; onSave: (faq: Faq) => void; onDelete: () => void }) {
  const saved = useSavedNote();
  const [question, setQuestion] = useState(faq.question);
  const [answer, setAnswer] = useState(faq.answer);
  const [phrases, setPhrases] = useState(faq.phrases.join(", "));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave({
      ...faq,
      question: cleanText(question, 120) || faq.question,
      answer: cleanText(answer, 400) || faq.answer,
      phrases: parsePhrases(phrases)
    });
    saved.show();
  };

  return (
    <details className="anc-faq">
      <summary>{faq.question}</summary>
      <form className="anc-fields" onSubmit={onSubmit}>
        <label htmlFor={`${faq.id}-q`}>Question</label>
        <input id={`${faq.id}-q`} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={120} required />
        <label htmlFor={`${faq.id}-a`}>Approved answer</label>
        <textarea id={`${faq.id}-a`} value={answer} onChange={(event) => setAnswer(event.target.value)} rows={3} maxLength={400} required />
        <label htmlFor={`${faq.id}-p`}>Phrases that bring up this answer, separated by commas</label>
        <input id={`${faq.id}-p`} value={phrases} onChange={(event) => setPhrases(event.target.value)} />
        <div className="anc-form-actions">
          <button type="submit" className="anc-button anc-button-small">
            Save answer
          </button>
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={onDelete}>
            Delete
          </button>
          {saved.note}
        </div>
      </form>
    </details>
  );
}

function Answers({ data, update }: { data: AssistantData; update: (change: (data: AssistantData) => AssistantData) => void }) {
  const added = useSavedNote();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [phrases, setPhrases] = useState("");

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const faq: Faq = {
      id: makeId("faq"),
      question: cleanText(question, 120),
      answer: cleanText(answer, 400),
      phrases: parsePhrases(phrases)
    };
    if (!faq.question || !faq.answer) return;
    update((current) => ({ ...current, faqs: [...current.faqs, faq] }));
    setQuestion("");
    setAnswer("");
    setPhrases("");
    added.show("Answer added.");
  };

  return (
    <div className="anc-admin-columns">
      <div>
        <p className="anc-admin-summary">
          {data.faqs.length} approved answers. The assistant only uses these; anything else goes to the team.
        </p>
        {data.faqs.length === 0 ? (
          <p className="anc-sample-empty">No approved answers. Every question will go to the team until you add one.</p>
        ) : (
          <div className="anc-faq-list">
            {data.faqs.map((faq) => (
              <FaqEditor
                key={faq.id}
                faq={faq}
                onSave={(next) =>
                  update((current) => ({ ...current, faqs: current.faqs.map((item) => (item.id === next.id ? next : item)) }))
                }
                onDelete={() => update((current) => ({ ...current, faqs: current.faqs.filter((item) => item.id !== faq.id) }))}
              />
            ))}
          </div>
        )}
      </div>
      <form className="anc-sample anc-fields" onSubmit={onAdd} aria-labelledby="add-answer-title">
        <h2 id="add-answer-title">Add an answer</h2>
        <label htmlFor="new-q">Question</label>
        <input id="new-q" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={120} required />
        <label htmlFor="new-a">Approved answer</label>
        <textarea id="new-a" value={answer} onChange={(event) => setAnswer(event.target.value)} rows={3} maxLength={400} required />
        <label htmlFor="new-p">Phrases, separated by commas</label>
        <input id="new-p" value={phrases} onChange={(event) => setPhrases(event.target.value)} placeholder="warranty, guarantee" />
        <div className="anc-form-actions">
          <button type="submit" className="anc-button anc-button-small">
            Add answer
          </button>
          {added.note}
        </div>
      </form>
    </div>
  );
}

function Settings({ data, update }: { data: AssistantData; update: (change: (data: AssistantData) => AssistantData) => void }) {
  const saved = useSavedNote();
  const [greeting, setGreeting] = useState(data.settings.greeting);
  const [teamHours, setTeamHours] = useState(data.settings.teamHours);
  const [handoverMessage, setHandoverMessage] = useState(data.settings.handoverMessage);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => ({
      ...current,
      settings: {
        greeting: cleanText(greeting, 300) || current.settings.greeting,
        teamHours: cleanText(teamHours, 80) || current.settings.teamHours,
        handoverMessage: cleanText(handoverMessage, 300) || current.settings.handoverMessage
      }
    }));
    saved.show();
  };

  return (
    <form className="anc-sample anc-fields anc-settings-form" onSubmit={onSubmit}>
      <label htmlFor="greeting">Greeting</label>
      <textarea id="greeting" value={greeting} onChange={(event) => setGreeting(event.target.value)} rows={2} maxLength={300} required />
      <label htmlFor="team-hours">Team hours</label>
      <input id="team-hours" value={teamHours} onChange={(event) => setTeamHours(event.target.value)} maxLength={80} required />
      <label htmlFor="handover">Hand-over message</label>
      <textarea
        id="handover"
        value={handoverMessage}
        onChange={(event) => setHandoverMessage(event.target.value)}
        rows={2}
        maxLength={300}
        required
      />
      <p className="anc-field-help">Sent when the assistant passes a chat to the team.</p>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save settings
        </button>
        {saved.note}
      </div>
    </form>
  );
}

/** The sample admin for the service chat assistant: inbox, approved answers and settings. */
export function AssistantAdmin() {
  const { data, status, update, reset } = useSampleData(assistantStore);
  return (
    <SampleState status={status}>
      {data && (
        <>
          <Tabs
            label="Assistant admin"
            tabs={[
              { id: "inbox", label: "Inbox", content: <Inbox data={data} update={update} /> },
              { id: "answers", label: "Answers", content: <Answers data={data} update={update} /> },
              { id: "settings", label: "Settings", content: <Settings data={data} update={update} /> }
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
