"use client";

import { Send } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ResetButton, SampleState } from "@/components/samples/SampleUi";
import { assistantStore, useSampleData } from "@/components/samples/useSampleData";
import { clearVisitorChat, sendVisitorMessage, visitorChatId } from "@/lib/samples/assistant";
import { shortTime } from "@/lib/samples/common";

const quickReplies = ["When are you open?", "Which areas do you cover?", "How do I book a visit?", "How can I pay?", "Talk to a person"];

const speaker = { visitor: "You", assistant: "Assistant", team: "Team" } as const;

/** The visitor side of the service chat assistant: a chat with quick replies and a hand-over to the team. */
export function AssistantSample() {
  const { data, status, update, reset } = useSampleData(assistantStore);
  const [text, setText] = useState("");
  const log = useRef<HTMLOListElement>(null);
  const chat = data?.chats.find((item) => item.id === visitorChatId) ?? null;
  const withTeam = chat?.status === "team";
  const messageCount = chat?.messages.length ?? 0;

  useEffect(() => {
    // Keep the newest message in view as the chat grows.
    if (log.current && messageCount > 0) log.current.scrollTop = log.current.scrollHeight;
  }, [messageCount]);

  const send = (message: string) => {
    if (!message.trim()) return;
    update((current) => sendVisitorMessage(current, message, new Date()));
    setText("");
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(text);
  };

  return (
    <SampleState status={status}>
      {data && (
        <div className="anc-sample anc-chat">
          <div className="anc-chat-head">
            <div>
              <h2>Home repair and AC service</h2>
              <p>Team hours: {data.settings.teamHours}</p>
              <p>Automatic replies from approved answers, not a person.</p>
            </div>
            <span className={`anc-pill${withTeam ? " is-red" : ""}`}>{withTeam ? "With the team" : "Assistant answering"}</span>
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the log scrolls, so keyboard users need to reach it (WCAG 2.1.1). */}
          <ol className="anc-chat-log" ref={log} aria-label="Chat messages" aria-live="polite" tabIndex={0}>
            <li className="anc-msg is-assistant">
              <span className="visually-hidden">Assistant: </span>
              {data.settings.greeting}
            </li>
            {chat?.messages.map((message) => (
              <li key={message.id} className={`anc-msg is-${message.from}`}>
                <span className="anc-msg-who">
                  {speaker[message.from]}
                  <span className="visually-hidden">:</span>
                </span>
                {message.text}
                <time dateTime={message.at}>{shortTime(message.at)}</time>
              </li>
            ))}
          </ol>
          {withTeam ? (
            <p className="anc-chat-note">The assistant has stopped answering. Messages you send now go to the team.</p>
          ) : (
            <fieldset className="anc-chips">
              <legend className="visually-hidden">Quick replies</legend>
              {quickReplies.map((reply) => (
                <button key={reply} type="button" className="anc-chip" onClick={() => send(reply)}>
                  {reply}
                </button>
              ))}
            </fieldset>
          )}
          <form className="anc-chat-form" onSubmit={onSubmit}>
            <label className="visually-hidden" htmlFor="chat-message">
              Your message
            </label>
            <input
              id="chat-message"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={withTeam ? "Message the team" : "Ask a question"}
              autoComplete="off"
              maxLength={400}
            />
            <button type="submit" className="anc-button" disabled={!text.trim()} aria-label="Send">
              <Send size={16} aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
          <div className="anc-sample-foot">
            {chat && (
              <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => update(clearVisitorChat)}>
                Start a new chat
              </button>
            )}
            <ResetButton onReset={reset} />
          </div>
        </div>
      )}
    </SampleState>
  );
}
