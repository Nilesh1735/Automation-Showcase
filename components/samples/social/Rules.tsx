"use client";

import { Plus } from "lucide-react";
import { type FormEvent, type Ref, useState } from "react";
import { Feedback, inboxView, Pill, Stats, useAct, ViewHead, type ViewProps } from "@/components/samples/social/shared";
import {
  type Channel,
  channelNames,
  contactName,
  deleteRule,
  duplicateRule,
  flowById,
  postById,
  type Rule,
  type RuleAction,
  type RuleInput,
  type RuleTrigger,
  receiveComment,
  receiveCustomerMessage,
  ruleActions,
  saveRule,
  templateById,
  toggleRule
} from "@/lib/samples/social";

export const actionNames: Record<RuleAction, string> = {
  text: "Send a text reply",
  template: "Send a template",
  flow: "Send a flow",
  public: "Reply under the comment",
  private: "Reply in a private message"
};

const heads: Record<Channel, { title: string; text: string }> = {
  whatsapp: { title: "Automation rules", text: "Auto-replies to WhatsApp messages that contain a keyword." },
  instagram: { title: "Automation rules", text: "Auto-replies to comments and direct messages, for every post or just one." },
  facebook: { title: "Automation rules", text: "Auto-replies to Page comments and Messenger chats." }
};

const messageWord: Record<Channel, string> = { whatsapp: "message", instagram: "direct message", facebook: "Messenger message" };

function blankRule(channel: Channel): RuleInput {
  return {
    channel,
    trigger: channel === "whatsapp" ? "message" : "comment",
    name: "",
    keywords: "",
    match: "contains",
    priority: 0,
    action: channel === "whatsapp" ? "text" : "private",
    reply: "",
    templateId: "",
    flowId: "",
    postId: "",
    active: true,
    saveLead: false
  };
}

function RuleForm({
  channel,
  data,
  initial,
  ruleId,
  onDone
}: Pick<ViewProps, "data"> & { channel: Channel; initial: RuleInput; ruleId?: string; onDone: (saved: RuleInput | null) => void }) {
  const [rule, setRule] = useState<RuleInput>(initial);
  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) => setRule((current) => ({ ...current, [key]: value }));
  const actions = ruleActions(channel, rule.trigger);
  const action = actions.includes(rule.action) ? rule.action : (actions[0] ?? "text");
  const posts = data.posts.filter((post) => post.channel === channel && post.status === "published");
  const id = ruleId ?? "new";

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onDone({ ...rule, action, priority: Number(rule.priority) || 0 });
  };

  return (
    <form className="anc-sample anc-fields anc-rule-form" onSubmit={onSubmit} aria-labelledby={`rule-form-${id}`}>
      <h3 id={`rule-form-${id}`}>{ruleId ? `Edit ${initial.name}` : "New rule"}</h3>
      <div className="anc-field-row">
        <div>
          <label htmlFor={`rule-name-${id}`}>Rule name</label>
          <input id={`rule-name-${id}`} value={rule.name} onChange={(event) => set("name", event.target.value)} maxLength={40} required />
        </div>
        {channel !== "whatsapp" && (
          <div>
            <label htmlFor={`rule-trigger-${id}`}>Replies to</label>
            <select id={`rule-trigger-${id}`} value={rule.trigger} onChange={(event) => set("trigger", event.target.value as RuleTrigger)}>
              <option value="comment">A comment</option>
              <option value="message">A {messageWord[channel]}</option>
            </select>
          </div>
        )}
        {rule.trigger === "comment" && (
          <div>
            <label htmlFor={`rule-post-${id}`}>On</label>
            <select id={`rule-post-${id}`} value={rule.postId} onChange={(event) => set("postId", event.target.value)}>
              <option value="">Every post</option>
              {posts.map((post) => (
                <option key={post.id} value={post.id}>
                  {post.caption.slice(0, 40)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor={`rule-priority-${id}`}>Priority</label>
          <input
            id={`rule-priority-${id}`}
            type="number"
            min={-9}
            max={99}
            inputMode="numeric"
            value={rule.priority}
            onChange={(event) => set("priority", Number(event.target.value))}
          />
        </div>
      </div>
      <div className="anc-field-row">
        <div>
          <label htmlFor={`rule-keywords-${id}`}>Keywords, separated by commas</label>
          <input
            id={`rule-keywords-${id}`}
            value={Array.isArray(rule.keywords) ? rule.keywords.join(", ") : rule.keywords}
            onChange={(event) => set("keywords", event.target.value)}
            placeholder="book, visit"
            aria-describedby={`rule-keywords-help-${id}`}
          />
          <p className="anc-field-help" id={`rule-keywords-help-${id}`}>
            Leave empty to reply to everything.
          </p>
        </div>
        <div>
          <label htmlFor={`rule-match-${id}`}>Match</label>
          <select id={`rule-match-${id}`} value={rule.match} onChange={(event) => set("match", event.target.value as RuleInput["match"])}>
            <option value="contains">Contains a keyword</option>
            <option value="exact">Is exactly a keyword</option>
          </select>
        </div>
        <div>
          <label htmlFor={`rule-action-${id}`}>Reply</label>
          <select id={`rule-action-${id}`} value={action} onChange={(event) => set("action", event.target.value as RuleAction)}>
            {actions.map((item) => (
              <option key={item} value={item}>
                {actionNames[item]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {action === "template" && (
        <>
          <label htmlFor={`rule-template-${id}`}>Template</label>
          <select id={`rule-template-${id}`} value={rule.templateId} onChange={(event) => set("templateId", event.target.value)} required>
            <option value="">Pick a template</option>
            {data.templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
                {template.status === "approved" ? "" : ` (${template.status === "waiting" ? "waiting for approval" : "rejected"})`}
              </option>
            ))}
          </select>
        </>
      )}
      {action === "flow" && (
        <>
          <label htmlFor={`rule-flow-${id}`}>Flow</label>
          <select id={`rule-flow-${id}`} value={rule.flowId} onChange={(event) => set("flowId", event.target.value)} required>
            <option value="">Pick a flow</option>
            {data.flows.map((flow) => (
              <option key={flow.id} value={flow.id}>
                {flow.name}
                {flow.status === "published" ? "" : ` (${flow.status})`}
              </option>
            ))}
          </select>
        </>
      )}
      {action !== "template" && action !== "flow" && (
        <>
          <label htmlFor={`rule-reply-${id}`}>Reply text</label>
          <textarea
            id={`rule-reply-${id}`}
            value={rule.reply}
            onChange={(event) => set("reply", event.target.value)}
            rows={2}
            maxLength={400}
            required
            aria-describedby={`rule-reply-help-${id}`}
          />
          <p className="anc-field-help" id={`rule-reply-help-${id}`}>
            {"{{1}}"} becomes the customer&apos;s name.
          </p>
        </>
      )}
      <label className="anc-check">
        <input type="checkbox" checked={rule.active} onChange={(event) => set("active", event.target.checked)} />
        Turn the rule on
      </label>
      <label className="anc-check">
        <input type="checkbox" checked={Boolean(rule.saveLead)} onChange={(event) => set("saveLead", event.target.checked)} />
        Save as a lead
      </label>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save rule
        </button>
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function replyText(data: ViewProps["data"], rule: Rule) {
  if (rule.action === "template") return templateById(data, rule.templateId)?.name ?? "Missing template";
  if (rule.action === "flow") return flowById(data, rule.flowId)?.name ?? "Missing flow";
  return rule.reply;
}

function Tester({ channel, data, update, go }: ViewProps & { channel: Channel }) {
  const { say, feedback } = useAct(update);
  const [trigger, setTrigger] = useState<RuleTrigger>(channel === "whatsapp" ? "message" : "comment");
  const [contactId, setContactId] = useState(data.contacts[0]?.id ?? "");
  const posts = data.posts.filter((post) => post.channel === channel && post.status === "published");
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const [text, setText] = useState("");
  const [opened, setOpened] = useState(false);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let line = "";
    let chat = false;
    update((current) => {
      const result =
        trigger === "comment"
          ? receiveComment(current, postId || (posts[0]?.id ?? ""), contactId, text, new Date())
          : receiveCustomerMessage(current, channel, contactId, text, new Date());
      const who = contactName(current, contactId);
      if (result.rule && result.replied) line = `Rule ${result.rule.name} replied to ${who}.`;
      else if (result.rule) line = `Rule ${result.rule.name} matched, but couldn't reply. See the message log on the settings page.`;
      else if (result.away) line = "No rule matched. It's outside opening hours, so the away message replied.";
      else line = "No rule matched, so nothing replied.";
      if (result.leadId) line += ` ${who} is on the Leads page.`;
      chat = Boolean(result.conversationId);
      return result.data;
    });
    say(line);
    setOpened(chat);
    setText("");
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby={`${channel}-tester-title`}>
      <h3 id={`${channel}-tester-title`}>Try a rule</h3>
      <p className="anc-field-help">Write as a customer and see which rule replies. It lands in the inbox like a real one.</p>
      <div className="anc-field-row">
        {channel !== "whatsapp" && (
          <div>
            <label htmlFor={`${channel}-test-trigger`}>Send</label>
            <select id={`${channel}-test-trigger`} value={trigger} onChange={(event) => setTrigger(event.target.value as RuleTrigger)}>
              <option value="comment">A comment</option>
              <option value="message">A {messageWord[channel]}</option>
            </select>
          </div>
        )}
        <div>
          <label htmlFor={`${channel}-test-contact`}>From</label>
          <select id={`${channel}-test-contact`} value={contactId} onChange={(event) => setContactId(event.target.value)}>
            {data.contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name}
              </option>
            ))}
          </select>
        </div>
        {trigger === "comment" && (
          <div>
            <label htmlFor={`${channel}-test-post`}>On</label>
            <select id={`${channel}-test-post`} value={postId} onChange={(event) => setPostId(event.target.value)}>
              {posts.map((post) => (
                <option key={post.id} value={post.id}>
                  {post.caption.slice(0, 40)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <label htmlFor={`${channel}-test-text`}>{trigger === "comment" ? "Comment" : "Message"}</label>
      <input
        id={`${channel}-test-text`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={trigger === "comment" ? "Is a slot available this week?" : "What are your opening hours?"}
        maxLength={400}
        required
      />
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Send it
        </button>
        {opened && (
          <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go(inboxView[channel])}>
            Open the chat
          </button>
        )}
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

/** One channel's auto-reply rules: counts, the table, a form to add or edit, and a box to try them. */
export function Rules({ channel, data, update, go, headingRef }: ViewProps & { channel: Channel; headingRef: Ref<HTMLHeadingElement> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { say, feedback } = useAct(update);
  const rules = data.rules.filter((rule) => rule.channel === channel);
  const active = rules.filter((rule) => rule.active).length;
  const autoReplies =
    data.conversations
      .filter((item) => item.channel === channel)
      .flatMap((item) => item.messages.filter((message) => message.from === "auto")).length +
    data.posts
      .filter((post) => post.channel === channel)
      .flatMap((post) => post.comments.flatMap((comment) => comment.replies.filter((reply) => reply.auto))).length;
  const stats: [string, number][] =
    channel === "whatsapp"
      ? [
          ["Active rules", active],
          ["All rules", rules.length],
          ["Auto-replies sent", autoReplies]
        ]
      : [
          ["Active rules", active],
          ["Comment rules", rules.filter((rule) => rule.trigger === "comment").length],
          ["Message rules", rules.filter((rule) => rule.trigger === "message").length]
        ];

  const done = (saved: RuleInput | null, ruleId?: string) => {
    setEditing(null);
    if (!saved) return;
    update((current) => saveRule(current, saved, new Date(), ruleId));
    say(`Rule ${saved.name || "Untitled rule"} saved.`);
  };

  const editingRule = rules.find((rule) => rule.id === editing);

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title={heads[channel].title}
        text={heads[channel].text}
        actions={
          <button type="button" className="anc-button anc-button-small" onClick={() => setEditing("new")} disabled={editing === "new"}>
            <Plus size={16} aria-hidden="true" />
            New rule
          </button>
        }
      />
      <Stats label={`${channelNames[channel]} rule counts`} items={stats} />
      {editing === "new" && <RuleForm channel={channel} data={data} initial={blankRule(channel)} onDone={(saved) => done(saved)} />}
      {editingRule && (
        <RuleForm
          key={editingRule.id}
          channel={channel}
          data={data}
          initial={editingRule}
          ruleId={editingRule.id}
          onDone={(saved) => done(saved, editingRule.id)}
        />
      )}
      <Feedback feedback={feedback} />
      {rules.length === 0 ? (
        <p className="anc-sample-empty">No rules yet. Add one and replies go out on their own.</p>
      ) : (
        <div className="anc-table-card">
          <table className="anc-table anc-social-table">
            <caption className="visually-hidden">{channelNames[channel]} automation rules</caption>
            <thead>
              <tr>
                <th scope="col">Rule</th>
                {channel !== "whatsapp" && <th scope="col">Replies to</th>}
                <th scope="col">Keywords</th>
                <th scope="col">Reply</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <th scope="row">
                    {rule.name}
                    <span className="anc-table-sub">Priority {rule.priority}</span>
                  </th>
                  {channel !== "whatsapp" && (
                    <td data-label="Replies to">
                      {rule.trigger === "comment"
                        ? `Comments on ${rule.postId ? `"${postById(data, rule.postId)?.caption.slice(0, 32) ?? "a deleted post"}"` : "every post"}`
                        : `${messageWord[channel].charAt(0).toUpperCase()}${messageWord[channel].slice(1)}s`}
                    </td>
                  )}
                  <td data-label="Keywords">
                    {rule.keywords.length === 0 ? (
                      "Anything"
                    ) : (
                      <span className="anc-lead-tags">
                        {rule.keywords.map((keyword) => (
                          <Pill key={keyword}>{keyword}</Pill>
                        ))}
                        <span className="anc-table-sub">{rule.match === "exact" ? "exact match" : "contains"}</span>
                      </span>
                    )}
                  </td>
                  <td data-label="Reply">
                    {actionNames[rule.action]}
                    <span className="anc-table-sub">{replyText(data, rule)}</span>
                  </td>
                  <td data-label="Status">
                    <Pill tone={rule.active ? "ink" : "plain"}>{rule.active ? "Active" : "Paused"}</Pill>
                    {rule.saveLead && <span className="anc-table-sub">Saves a lead</span>}
                  </td>
                  <td data-label="Actions">
                    <span className="anc-row-actions">
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => update((current) => toggleRule(current, rule.id, new Date()))}
                      >
                        {rule.active ? "Pause" : "Turn on"}
                        <span className="visually-hidden"> {rule.name}</span>
                      </button>
                      <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => setEditing(rule.id)}>
                        Edit<span className="visually-hidden"> {rule.name}</span>
                      </button>
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => update((current) => duplicateRule(current, rule.id, new Date()))}
                      >
                        Copy<span className="visually-hidden"> {rule.name}</span>
                      </button>
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => {
                          update((current) => deleteRule(current, rule.id, new Date()));
                          say(`Rule ${rule.name} deleted.`);
                        }}
                      >
                        Delete<span className="visually-hidden"> {rule.name}</span>
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="anc-howto">
        <p>
          <strong>How rules work.</strong> Each new {channel === "whatsapp" ? "message" : "comment or message"} is checked against the
          active rules. When more than one matches, the higher priority wins.
          {channel === "whatsapp" ? " With no match outside opening hours, the away message replies." : ""}
        </p>
      </div>
      <Tester channel={channel} data={data} update={update} go={go} />
    </div>
  );
}
