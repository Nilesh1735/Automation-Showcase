"use client";

import { useId, useState } from "react";
import type { Channel } from "@/lib/domain";

export type RuleDraft = {
  id: string;
  trigger: "message" | "comment";
  name: string;
  keywords: string[];
  match: "contains" | "exact" | "regex";
  action: "text" | "template" | "flow" | "reply";
  reply: string;
  private_reply: string;
  template_id: string | null;
  flow_id: string | null;
  post_ids: string[];
  followers_only: boolean;
  save_lead: boolean;
};

type Choice = { id: string; name: string };
type Post = { id: string; caption: string; at: string };

/** The rule editor's fields. What shows depends on the channel, when the rule runs and what it sends. */
export function RuleFields({
  channel,
  rule,
  templates,
  flows,
  posts
}: {
  channel: Channel;
  rule: RuleDraft | null;
  templates: Choice[];
  flows: Choice[];
  posts: Post[] | null;
}) {
  const id = useId();
  const [trigger, setTrigger] = useState<"message" | "comment">(
    rule?.trigger ?? (channel === "whatsapp" ? "message" : "comment")
  );
  const [match, setMatch] = useState(rule ? (rule.keywords.length === 0 ? "any" : rule.match) : "contains");
  const [action, setAction] = useState(rule?.action ?? "text");
  const [postScope, setPostScope] = useState(rule && rule.post_ids.length > 0 ? "some" : "all");
  const social = channel !== "whatsapp";
  return (
    <>
      <input type="hidden" name="channel" value={channel} />
      {rule && <input type="hidden" name="rule" value={rule.id} />}
      <label htmlFor={`${id}-name`}>Rule name</label>
      <input
        id={`${id}-name`}
        name="name"
        required
        maxLength={60}
        defaultValue={rule?.name ?? ""}
        placeholder="Price question"
      />
      {social && (
        <fieldset>
          <legend>Runs on</legend>
          <div className="anc-choice">
            <label className="anc-check">
              <input
                type="radio"
                name="trigger"
                value="comment"
                checked={trigger === "comment"}
                onChange={() => setTrigger("comment")}
              />
              <span>Comments on posts</span>
            </label>
            <label className="anc-check">
              <input
                type="radio"
                name="trigger"
                value="message"
                checked={trigger === "message"}
                onChange={() => setTrigger("message")}
              />
              <span>Direct messages</span>
            </label>
          </div>
        </fieldset>
      )}
      {social && trigger === "comment" && (
        <fieldset>
          <legend>Which posts</legend>
          <div className="anc-choice">
            <label className="anc-check">
              <input
                type="radio"
                name="posts"
                value="all"
                checked={postScope === "all"}
                onChange={() => setPostScope("all")}
              />
              <span>All posts</span>
            </label>
            <label className="anc-check">
              <input
                type="radio"
                name="posts"
                value="some"
                checked={postScope === "some"}
                onChange={() => setPostScope("some")}
              />
              <span>Chosen posts</span>
            </label>
          </div>
          {postScope === "some" &&
            (posts && posts.length > 0 ? (
              <ul className="anc-rows">
                {posts.map((post) => (
                  <li key={post.id}>
                    <label className="anc-check">
                      <input
                        type="checkbox"
                        name="post_ids"
                        value={post.id}
                        defaultChecked={rule?.post_ids.includes(post.id)}
                      />
                      <span>
                        {post.caption.slice(0, 90) || "No caption"} <span className="anc-table-sub">{post.at}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="anc-field-help">Posts load once the account is connected.</p>
            ))}
        </fieldset>
      )}
      <label htmlFor={`${id}-match`}>Keywords match</label>
      <select
        id={`${id}-match`}
        name="match"
        value={match}
        onChange={(event) => setMatch(event.target.value as typeof match)}
      >
        <option value="any">Any {trigger === "comment" ? "comment" : "message"}</option>
        <option value="contains">Contains a keyword</option>
        <option value="exact">Is exactly a keyword</option>
        <option value="regex">Matches a pattern (regex)</option>
      </select>
      {match !== "any" && (
        <>
          <label htmlFor={`${id}-keywords`}>
            {match === "regex" ? "Patterns, one per line" : "Keywords, separated by commas"}
          </label>
          <textarea
            id={`${id}-keywords`}
            name="keywords"
            rows={2}
            defaultValue={rule?.keywords.join(match === "regex" ? "\n" : ", ") ?? ""}
            placeholder={match === "regex" ? "price|cost|rate" : "price, cost, rate"}
          />
        </>
      )}
      {channel === "whatsapp" && (
        <>
          <label htmlFor={`${id}-action`}>Sends</label>
          <select
            id={`${id}-action`}
            name="action"
            value={action}
            onChange={(event) => setAction(event.target.value as typeof action)}
          >
            <option value="text">A text reply</option>
            <option value="template" disabled={templates.length === 0}>
              A template{templates.length === 0 ? " (none approved yet)" : ""}
            </option>
            <option value="flow" disabled={flows.length === 0}>
              A form (WhatsApp Flow){flows.length === 0 ? " (none published yet)" : ""}
            </option>
          </select>
        </>
      )}
      {channel === "whatsapp" && action === "template" && (
        <>
          <label htmlFor={`${id}-template`}>Template</label>
          <select id={`${id}-template`} name="template" defaultValue={rule?.template_id ?? templates[0]?.id}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <p className="anc-field-help">Its values are filled with the customer&apos;s WhatsApp name.</p>
        </>
      )}
      {channel === "whatsapp" && action === "flow" && (
        <>
          <label htmlFor={`${id}-flow`}>Form</label>
          <select id={`${id}-flow`} name="flow" defaultValue={rule?.flow_id ?? flows[0]?.id}>
            {flows.map((flow) => (
              <option key={flow.id} value={flow.id}>
                {flow.name}
              </option>
            ))}
          </select>
        </>
      )}
      {(action !== "template" || channel !== "whatsapp") && (
        <>
          <label htmlFor={`${id}-reply`}>
            {trigger === "comment"
              ? "Public reply under the comment"
              : channel === "whatsapp" && action === "flow"
                ? "Message with the form"
                : "Reply"}
          </label>
          <textarea id={`${id}-reply`} name="reply" rows={3} maxLength={1000} defaultValue={rule?.reply ?? ""} />
        </>
      )}
      {social && trigger === "comment" && (
        <>
          <label htmlFor={`${id}-private`}>Private reply by direct message</label>
          <textarea
            id={`${id}-private`}
            name="private_reply"
            rows={3}
            maxLength={1000}
            defaultValue={rule?.private_reply ?? ""}
          />
          <p className="anc-field-help">Meta allows one private reply per comment, within 7 days of it.</p>
        </>
      )}
      <p className="anc-field-help">
        {social
          ? "Use {{username}} for their @name and {{name}} for their name."
          : "Use {{name}} for the customer's WhatsApp name."}
      </p>
      {channel === "instagram" && (
        <label className="anc-check" htmlFor={`${id}-followers`}>
          <input id={`${id}-followers`} type="checkbox" name="followers_only" defaultChecked={rule?.followers_only} />
          <span>Only for people who follow the account (direct messages)</span>
        </label>
      )}
      <label className="anc-check" htmlFor={`${id}-lead`}>
        <input id={`${id}-lead`} type="checkbox" name="save_lead" defaultChecked={rule?.save_lead} />
        <span>Save as a lead</span>
      </label>
    </>
  );
}
