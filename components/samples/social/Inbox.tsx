"use client";

import { Send } from "lucide-react";
import { type FormEvent, type Ref, useEffect, useRef, useState } from "react";
import { Feedback, Filters, Pill, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import {
  assignConversation,
  type Channel,
  type ConversationStatus,
  canSendText,
  channelNames,
  contactName,
  isReplyDue,
  lastMessage,
  markChatAsLead,
  markRead,
  receiveCustomerMessage,
  sendReply,
  sendTemplateInChat,
  setConversationStatus
} from "@/lib/samples/social";
import { openLeadFor } from "@/lib/samples/social-leads";

const heads: Record<Channel, { title: string; text: string }> = {
  whatsapp: { title: "Live chat", text: "Every WhatsApp chat in one list, with auto-replies and who is handling each one." },
  instagram: { title: "Direct messages", text: "Instagram messages, including private replies to comments." },
  facebook: { title: "Messages", text: "Messenger chats from your Facebook Page." }
};

const settingsView = { whatsapp: "wa-setup", instagram: "ig-settings", facebook: "fb-settings" } as const;
const statusNames: Record<ConversationStatus, string> = { open: "Open", pending: "Waiting on customer", resolved: "Resolved" };

/** One channel's inbox: the chat list with filters, the open chat, replies, and a box to write as the customer. */
export function Inbox({
  channel,
  data,
  update,
  go,
  openId = "",
  headingRef
}: ViewProps & { channel: Channel; headingRef: Ref<HTMLHeadingElement> }) {
  const now = new Date();
  const [status, setStatus] = useState<ConversationStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(openId);
  const [text, setText] = useState("");
  const [customerText, setCustomerText] = useState("");
  const [templateId, setTemplateId] = useState("");
  const reply = useAct(update);
  const test = useAct(update);
  const log = useRef<HTMLOListElement>(null);

  const all = data.conversations
    .filter((item) => item.channel === channel)
    .sort((a, b) => (lastMessage(b)?.at ?? "").localeCompare(lastMessage(a)?.at ?? ""));
  const query = search.trim().toLowerCase();
  const list = all
    .filter((item) => status === "all" || item.status === status)
    .filter(
      (item) =>
        !query ||
        contactName(data, item.contactId).toLowerCase().includes(query) ||
        item.messages.some((message) => message.text.toLowerCase().includes(query))
    );
  const active = list.find((item) => item.id === selectedId) ?? list[0] ?? null;
  const activeId = active?.id ?? "";
  const unread = active?.unread ?? 0;
  const name = active ? contactName(data, active.contactId) : "";
  const lead = active ? openLeadFor(data, active.contactId) : null;
  const connected = data.accounts[channel].connected;
  const textAllowed = canSendText(active, now);
  const approved = data.templates.filter((template) => template.status === "approved");
  const count = active?.messages.length ?? 0;

  // Opening a chat marks it read.
  useEffect(() => {
    if (activeId && unread > 0) update((current) => markRead(current, activeId));
  }, [activeId, unread, update]);

  // Keep the newest message in view.
  useEffect(() => {
    if (log.current && count >= 0) log.current.scrollTop = log.current.scrollHeight;
  }, [count]);

  const onReply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!active) return;
    const result = reply.act((current) => sendReply(current, active.id, text, new Date()));
    if (!result?.error) setText("");
  };

  const onTemplate = () => {
    if (!active) return;
    reply.act((current) => sendTemplateInChat(current, active.id, templateId || (approved[0]?.id ?? ""), new Date()));
  };

  const onCustomer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!active || !customerText.trim()) return;
    let outcome = "";
    update((current) => {
      const result = receiveCustomerMessage(current, channel, active.contactId, customerText, new Date());
      outcome = result.rule
        ? result.replied
          ? `Rule ${result.rule.name} replied.`
          : `Rule ${result.rule.name} matched, but its reply isn't ready. The connection check on API setup says why.`
        : result.away
          ? "No rule matched, and it's outside opening hours, so the away message replied."
          : "No rule matched, so the chat waits for the team.";
      if (result.leadId) outcome += " Saved on the Leads page.";
      return result.data;
    });
    test.say(outcome);
    setCustomerText("");
  };

  const counts = (id: ConversationStatus | "all") => (id === "all" ? all.length : all.filter((item) => item.status === id).length);

  return (
    <div className="anc-social-view">
      <ViewHead headingRef={headingRef} title={heads[channel].title} text={heads[channel].text} />
      {!connected && (
        <div className="anc-howto">
          <p>{channelNames[channel]} isn&apos;t connected, so replies can&apos;t go out.</p>
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go(settingsView[channel])}>
            Open the settings
          </button>
        </div>
      )}
      <div className="anc-inbox">
        <div className="anc-social-list">
          <div className="anc-fields">
            <label htmlFor={`${channel}-search`}>Search chats</label>
            <input
              id={`${channel}-search`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name or message"
            />
          </div>
          <Filters
            label="Show chats"
            value={status}
            onChange={setStatus}
            options={[
              ["all", `All (${counts("all")})`],
              ["open", `Open (${counts("open")})`],
              ["pending", `Waiting (${counts("pending")})`],
              ["resolved", `Resolved (${counts("resolved")})`]
            ]}
          />
          {list.length === 0 ? (
            <p className="anc-sample-empty">No chats match.</p>
          ) : (
            <ul className="anc-inbox-list" aria-label={`${channelNames[channel]} chats`}>
              {list.map((item) => {
                const last = lastMessage(item);
                const due = isReplyDue(item, data.settings, now);
                return (
                  <li key={item.id}>
                    <button type="button" aria-pressed={item.id === activeId} onClick={() => setSelectedId(item.id)}>
                      <span className="anc-inbox-row">
                        <strong>{contactName(data, item.contactId)}</strong>
                        {last && <span className="anc-inbox-time">{when(last.at, now)}</span>}
                      </span>
                      <span className="anc-inbox-preview">{last?.text ?? "No messages yet"}</span>
                      <span className="anc-lead-tags">
                        {item.unread > 0 && <Pill tone="ink">{item.unread} unread</Pill>}
                        {due && <Pill tone="red">Reply due</Pill>}
                        {item.status !== "open" && <Pill>{statusNames[item.status]}</Pill>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {active && (
          <div className="anc-sample anc-inbox-chat">
            <div className="anc-chat-head">
              <div>
                <h3>{name}</h3>
                <p>
                  {data.contacts.find((contact) => contact.id === active.contactId)?.tag}. {channelNames[channel]}.
                </p>
                {lead ? (
                  <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go("leads", lead.id)}>
                    Open the lead
                  </button>
                ) : (
                  <button
                    type="button"
                    className="anc-button anc-button-small anc-button-ghost"
                    onClick={() => reply.act((current) => markChatAsLead(current, active.id, new Date()))}
                  >
                    Mark as a lead
                  </button>
                )}
              </div>
              <div className="anc-chat-controls anc-fields">
                <div>
                  <label htmlFor={`${channel}-status`}>Status</label>
                  <select
                    id={`${channel}-status`}
                    value={active.status}
                    onChange={(event) =>
                      update((current) => setConversationStatus(current, active.id, event.target.value as ConversationStatus))
                    }
                  >
                    {(Object.keys(statusNames) as ConversationStatus[]).map((id) => (
                      <option key={id} value={id}>
                        {statusNames[id]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${channel}-assignee`}>Handled by</label>
                  <select
                    id={`${channel}-assignee`}
                    value={active.assignee}
                    onChange={(event) => update((current) => assignConversation(current, active.id, event.target.value))}
                  >
                    <option value="">Nobody yet</option>
                    {data.team.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the log scrolls, so keyboard users need to reach it (WCAG 2.1.1). */}
            <ol className="anc-chat-log" ref={log} aria-label={`Messages with ${name}`} aria-live="polite" tabIndex={0}>
              {active.messages.map((message) => (
                <li
                  key={message.id}
                  className={`anc-msg ${message.from === "customer" ? "is-assistant" : message.from === "team" ? "is-visitor" : "is-auto"}`}
                >
                  <span className="anc-msg-who">
                    {message.from === "customer" ? name : message.from === "team" ? "Team" : "Auto-reply"}
                    <span className="visually-hidden">:</span>
                  </span>
                  {message.text}
                  <time dateTime={message.at}>
                    {when(message.at, now)}
                    {message.note ? `. ${message.note}` : ""}
                  </time>
                </li>
              ))}
            </ol>
            {connected && textAllowed && data.savedReplies.length > 0 && (
              <fieldset className="anc-chips">
                <legend className="visually-hidden">Saved replies</legend>
                {data.savedReplies.map((saved) => (
                  <button key={saved} type="button" className="anc-chip" onClick={() => setText(saved)}>
                    {saved}
                  </button>
                ))}
              </fieldset>
            )}
            {connected && !textAllowed ? (
              <div className="anc-chat-form anc-template-send anc-fields">
                <p className="anc-field-help">More than 24 hours since {name}&apos;s last message, so WhatsApp allows only a template.</p>
                <label htmlFor={`${channel}-template`}>Template</label>
                <select id={`${channel}-template`} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                  {approved.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="anc-button anc-button-small" onClick={onTemplate}>
                  Send the template
                </button>
              </div>
            ) : (
              <form className="anc-chat-form" onSubmit={onReply}>
                <label className="visually-hidden" htmlFor={`${channel}-reply`}>
                  Reply to {name}
                </label>
                <input
                  id={`${channel}-reply`}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder={`Reply to ${name}`}
                  autoComplete="off"
                  maxLength={600}
                  disabled={!connected}
                />
                <button type="submit" className="anc-button" disabled={!text.trim() || !connected} aria-label="Send">
                  <Send size={16} aria-hidden="true" />
                  <span>Send</span>
                </button>
              </form>
            )}
            <div className="anc-chat-note">
              <Feedback feedback={reply.feedback} />
            </div>
            <details className="anc-customer-test">
              <summary>Write as {name}</summary>
              <form className="anc-chat-form" onSubmit={onCustomer}>
                <label className="visually-hidden" htmlFor={`${channel}-customer`}>
                  Message from {name}
                </label>
                <input
                  id={`${channel}-customer`}
                  value={customerText}
                  onChange={(event) => setCustomerText(event.target.value)}
                  placeholder="Try: Can I book a visit?"
                  autoComplete="off"
                  maxLength={600}
                />
                <button type="submit" className="anc-button anc-button-small anc-button-ghost" disabled={!customerText.trim()}>
                  Send as {name}
                </button>
              </form>
              <div className="anc-chat-note">
                <Feedback feedback={test.feedback} />
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
