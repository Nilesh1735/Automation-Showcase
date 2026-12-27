"use client";

import { Plus, RefreshCw } from "lucide-react";
import { type FormEvent, Fragment, type Ref, useState } from "react";
import { Tabs } from "@/components/samples/SampleUi";
import { Feedback, Filters, inAnHour, Pill, Stats, useAct, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import {
  addFlow,
  audienceName,
  audienceOf,
  type Check,
  cancelCampaign,
  canMessage,
  canSendText,
  checkApprovals,
  completeSession,
  contactName,
  contactTags,
  conversationFor,
  createCampaign,
  deleteFlow,
  deleteTemplate,
  type FlowStatus,
  fillTemplate,
  flowById,
  flowCategories,
  flowFields,
  runWhatsAppChecks,
  saveTemplate,
  sendCampaign,
  sendDirect,
  sendFlow,
  setFlowStatus,
  setOptStatus,
  type Template,
  type TemplateCategory,
  type TemplateInput,
  templateById,
  templateCategories,
  updateSettings,
  type WhatsAppSettings,
  weekDays
} from "@/lib/samples/social";

type HeadProps = ViewProps & { headingRef: Ref<HTMLHeadingElement> };

const categoryNames: Record<TemplateCategory, string> = { marketing: "Marketing", utility: "Utility", authentication: "Authentication" };
const templateStatus: Record<Template["status"], { text: string; tone: "plain" | "ink" | "red" }> = {
  approved: { text: "Approved", tone: "ink" },
  waiting: { text: "Waiting for approval", tone: "plain" },
  rejected: { text: "Rejected", tone: "red" }
};

/* ---------- Direct message ---------- */

export function DirectMessage({ data, update, headingRef }: HeadProps) {
  const now = new Date();
  const approved = data.templates.filter((template) => template.status === "approved");
  const [contactId, setContactId] = useState(data.contacts[0]?.id ?? "");
  const [mode, setMode] = useState<"template" | "text">("template");
  const [templateId, setTemplateId] = useState(approved[0]?.id ?? "");
  const [text, setText] = useState("");
  const { act, feedback } = useAct(update);
  const contact = data.contacts.find((item) => item.id === contactId);
  const template = templateById(data, templateId);
  const textAllowed = canSendText(conversationFor(data, "whatsapp", contactId), now);
  const recent = data.log.filter((entry) => entry.area === "whatsapp" && / sent to /.test(entry.text)).slice(0, 6);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = act((current) => sendDirect(current, { contactId, mode, templateId, text }, new Date()));
    if (!result?.error) setText("");
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Direct message"
        text="Send one contact an approved template, or a text reply while their last message is less than 24 hours old."
      />
      <div className="anc-admin-columns">
        <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="direct-title">
          <h3 id="direct-title">Send a message</h3>
          <label htmlFor="direct-contact">To</label>
          <select id="direct-contact" value={contactId} onChange={(event) => setContactId(event.target.value)}>
            {data.contacts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.optedOut ? " (opted out)" : ""}
              </option>
            ))}
          </select>
          <fieldset className="anc-choice">
            <legend>Send</legend>
            <label>
              <input type="radio" name="direct-mode" checked={mode === "template"} onChange={() => setMode("template")} />
              Template
            </label>
            <label>
              <input type="radio" name="direct-mode" checked={mode === "text"} onChange={() => setMode("text")} />
              Text
            </label>
          </fieldset>
          {mode === "template" ? (
            <>
              <fieldset className="anc-template-choice">
                <legend>Template</legend>
                {approved.map((item) => (
                  <label key={item.id}>
                    <input type="radio" name="direct-template" checked={templateId === item.id} onChange={() => setTemplateId(item.id)} />
                    <span>
                      <strong>{item.name}</strong>
                      <span>
                        {item.language}, {categoryNames[item.category]}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {template && contact && (
                <div className="anc-howto">
                  <p>
                    <strong>Preview.</strong> {fillTemplate(template.body, contact.name)}
                  </p>
                </div>
              )}
              {contact && !canMessage(data, contact) && (
                <p className="anc-field-help">
                  {contact.optedOut ? `${contact.name} opted out, so templates won't go to them.` : `${contact.name} hasn't opted in yet.`}
                </p>
              )}
            </>
          ) : (
            <>
              <label htmlFor="direct-text">Message</label>
              <textarea id="direct-text" value={text} onChange={(event) => setText(event.target.value)} rows={3} maxLength={600} />
              {!textAllowed && contact && (
                <p className="anc-field-help">
                  {contact.name} hasn&apos;t written in the last 24 hours, so WhatsApp allows only a template.
                </p>
              )}
            </>
          )}
          <div className="anc-form-actions">
            <button type="submit" className="anc-button anc-button-small">
              Send
            </button>
          </div>
          <Feedback feedback={feedback} />
        </form>
        <div className="anc-social-side">
          <section className="anc-sample" aria-labelledby="direct-recent">
            <h3 id="direct-recent">Recently sent</h3>
            {recent.length === 0 ? (
              <p className="anc-sample-empty">Nothing sent yet.</p>
            ) : (
              <ol className="anc-rows anc-activity">
                {recent.map((entry) => (
                  <li key={entry.id}>
                    <time dateTime={entry.at}>{when(entry.at, now)}</time>
                    <span>{entry.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="anc-sample" aria-labelledby="direct-status">
            <h3 id="direct-status">Connection</h3>
            <p className="anc-field-help">
              {data.accounts.whatsapp.connected
                ? `${data.accounts.whatsapp.label}, in this sample only. Messages land in Live chat and go nowhere else.`
                : "WhatsApp is disconnected."}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ---------- Bulk campaigns ---------- */

function CampaignForm({ data, update, onDone }: Pick<ViewProps, "data" | "update"> & { onDone: (note: string) => void }) {
  const approved = data.templates.filter((template) => template.status === "approved");
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(approved[0]?.id ?? "");
  const [audience, setAudience] = useState("all");
  const [later, setLater] = useState(false);
  const [sendAt, setSendAt] = useState(inAnHour);
  const { act, feedback } = useAct(update);
  const reach = audienceOf(data, audience);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = act((current) => createCampaign(current, { name, templateId, audience, sendAt: later ? sendAt : null }, new Date()));
    if (result && !result.error) onDone(result.note ?? "Campaign saved.");
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="campaign-form-title">
      <h3 id="campaign-form-title">New campaign</h3>
      <div className="anc-field-row">
        <div>
          <label htmlFor="campaign-name">Name</label>
          <input id="campaign-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={50} required />
        </div>
        <div>
          <label htmlFor="campaign-template">Template</label>
          <select id="campaign-template" value={templateId} onChange={(event) => setTemplateId(event.target.value)} required>
            {approved.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="campaign-audience">Send to</label>
          <select id="campaign-audience" value={audience} onChange={(event) => setAudience(event.target.value)}>
            <option value="all">All contacts</option>
            {contactTags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="anc-field-help">
        Goes to {reach.reachable.length} of {reach.everyone.length} contacts.
        {reach.skipped > 0 ? ` ${reach.skipped} skipped: opted out${data.settings.optInOnly ? " or not opted in" : ""}.` : ""}
      </p>
      <label className="anc-check">
        <input type="checkbox" checked={later} onChange={(event) => setLater(event.target.checked)} />
        Schedule for later
      </label>
      {later && (
        <>
          <label htmlFor="campaign-when">Send at</label>
          <input id="campaign-when" type="datetime-local" value={sendAt} onChange={(event) => setSendAt(event.target.value)} required />
        </>
      )}
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small" disabled={approved.length === 0}>
          {later ? "Schedule campaign" : "Send campaign"}
        </button>
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => onDone("")}>
          Cancel
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

export function Campaigns({ data, update, headingRef }: HeadProps) {
  const now = new Date();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState("");
  const [search, setSearch] = useState("");
  const { act, say, feedback } = useAct(update);
  const query = search.trim().toLowerCase();
  const campaigns = data.campaigns.filter((campaign) => !query || campaign.name.toLowerCase().includes(query));
  const statusPill = { completed: ["Sent", "ink"], scheduled: ["Scheduled", "plain"], draft: ["Draft", "plain"] } as const;

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Bulk campaigns"
        text="Send an approved template to a group of contacts, now or later. Contacts who opted out are skipped."
        actions={
          <button type="button" className="anc-button anc-button-small" onClick={() => setAdding(true)} disabled={adding}>
            <Plus size={16} aria-hidden="true" />
            New campaign
          </button>
        }
      />
      <Stats
        label="Campaign counts"
        items={[
          ["Campaigns", data.campaigns.length],
          ["Scheduled", data.campaigns.filter((campaign) => campaign.status === "scheduled").length],
          ["Messages sent", data.campaigns.reduce((sum, campaign) => sum + campaign.sent, 0)],
          ["Skipped", data.campaigns.reduce((sum, campaign) => sum + campaign.skipped, 0)]
        ]}
      />
      {adding && (
        <CampaignForm
          data={data}
          update={update}
          onDone={(note) => {
            setAdding(false);
            say(note);
          }}
        />
      )}
      <Feedback feedback={feedback} />
      <div className="anc-table-card">
        <div className="anc-fields anc-table-search">
          <label htmlFor="campaign-search">Search campaigns</label>
          <input id="campaign-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {campaigns.length === 0 ? (
          <p className="anc-sample-empty">No campaigns match.</p>
        ) : (
          <table className="anc-table anc-social-table">
            <caption className="visually-hidden">Campaign history</caption>
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Status</th>
                <th scope="col">Audience</th>
                <th scope="col">Date</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((campaign) => {
                const template = templateById(data, campaign.templateId);
                const [label, tone] = statusPill[campaign.status];
                const reach = audienceOf(data, campaign.audience);
                return (
                  <Fragment key={campaign.id}>
                    <tr>
                      <th scope="row">
                        {campaign.name}
                        <span className="anc-table-sub">{template?.name ?? "Deleted template"}</span>
                      </th>
                      <td data-label="Status">
                        <Pill tone={tone}>{label}</Pill>
                      </td>
                      <td data-label="Audience">
                        {audienceName(campaign.audience)}
                        <span className="anc-table-sub">
                          {campaign.status === "completed"
                            ? `${campaign.sent} sent, ${campaign.skipped} skipped`
                            : `${reach.reachable.length} ${reach.reachable.length === 1 ? "contact" : "contacts"} now`}
                        </span>
                      </td>
                      <td data-label="Date">
                        {when(
                          campaign.status === "completed"
                            ? campaign.sendAt
                            : campaign.status === "scheduled"
                              ? campaign.sendAt
                              : campaign.createdAt,
                          now
                        )}
                      </td>
                      <td data-label="Actions">
                        <span className="anc-row-actions">
                          <button
                            type="button"
                            className="anc-button anc-button-small anc-button-ghost"
                            aria-expanded={open === campaign.id}
                            onClick={() => setOpen(open === campaign.id ? "" : campaign.id)}
                          >
                            Details<span className="visually-hidden"> of {campaign.name}</span>
                          </button>
                          {campaign.status !== "completed" && (
                            <button
                              type="button"
                              className="anc-button anc-button-small anc-button-ghost"
                              onClick={() => act((current) => sendCampaign(current, campaign.id, new Date()))}
                            >
                              Send now<span className="visually-hidden"> {campaign.name}</span>
                            </button>
                          )}
                          {campaign.status === "scheduled" && (
                            <button
                              type="button"
                              className="anc-button anc-button-small anc-button-ghost"
                              onClick={() => update((current) => cancelCampaign(current, campaign.id, new Date()))}
                            >
                              Unschedule<span className="visually-hidden"> {campaign.name}</span>
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                    {open === campaign.id && (
                      <tr className="anc-table-detail">
                        <td colSpan={5}>
                          <p>
                            <strong>Message:</strong> {template ? fillTemplate(template.body, "Customer 1") : "The template was deleted."}
                          </p>
                          <p>
                            {campaign.status === "completed"
                              ? `Sent ${when(campaign.sendAt, now)} to ${campaign.sent}. ${campaign.skipped} skipped because they opted out.`
                              : template?.status === "approved"
                                ? `Ready to send to ${reach.reachable.length}.`
                                : `Can't send yet: ${template?.name ?? "the template"} isn't approved.`}
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ---------- Templates ---------- */

function TemplateForm({
  update,
  initial,
  templateId,
  onDone
}: Pick<ViewProps, "update"> & { initial: TemplateInput; templateId?: string; onDone: (note: string) => void }) {
  const [form, setForm] = useState<TemplateInput>(initial);
  const { act, feedback } = useAct(update);
  const set = (key: keyof TemplateInput, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const id = templateId ?? "new";

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = act((current) => saveTemplate(current, form, new Date(), templateId));
    if (result && !result.error) onDone(result.note ?? "Saved.");
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby={`template-form-${id}`}>
      <h3 id={`template-form-${id}`}>{templateId ? `Edit ${initial.name}` : "New template"}</h3>
      <div className="anc-field-row">
        <div>
          <label htmlFor={`template-name-${id}`}>Name</label>
          <input
            id={`template-name-${id}`}
            value={form.name}
            onChange={(event) => set("name", event.target.value)}
            placeholder="visit_reminder"
            maxLength={40}
            required
            aria-describedby={`template-name-help-${id}`}
          />
          <p className="anc-field-help" id={`template-name-help-${id}`}>
            Lower-case letters, numbers and underscores.
          </p>
        </div>
        <div>
          <label htmlFor={`template-category-${id}`}>Category</label>
          <select id={`template-category-${id}`} value={form.category} onChange={(event) => set("category", event.target.value)}>
            {templateCategories.map((category) => (
              <option key={category} value={category}>
                {categoryNames[category]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`template-language-${id}`}>Language</label>
          <select id={`template-language-${id}`} value={form.language} onChange={(event) => set("language", event.target.value)}>
            <option>English</option>
            <option>Hindi</option>
          </select>
        </div>
      </div>
      <label htmlFor={`template-body-${id}`}>Message</label>
      <textarea
        id={`template-body-${id}`}
        value={form.body}
        onChange={(event) => set("body", event.target.value)}
        rows={3}
        maxLength={500}
        required
        aria-describedby={`template-body-help-${id}`}
      />
      <p className="anc-field-help" id={`template-body-help-${id}`}>
        {"{{1}}"} becomes the contact&apos;s name. Saving sends the template for approval.
      </p>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Send for approval
        </button>
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => onDone("")}>
          Cancel
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

export function Templates({ data, update, headingRef }: HeadProps) {
  const [category, setCategory] = useState<TemplateCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const { act, say, feedback } = useAct(update);
  const query = search.trim().toLowerCase();
  const templates = data.templates
    .filter((template) => category === "all" || template.category === category)
    .filter((template) => !query || template.name.includes(query) || template.body.toLowerCase().includes(query));
  const count = (status: Template["status"]) => data.templates.filter((template) => template.status === status).length;
  const editingTemplate = data.templates.find((template) => template.id === editing);
  const done = (note: string) => {
    setEditing(null);
    say(note);
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Templates"
        text="Message templates that Meta approves before they can be used in campaigns, rules and late replies."
        actions={
          <>
            <button
              type="button"
              className="anc-button anc-button-small anc-button-ghost"
              onClick={() => act((current) => checkApprovals(current, new Date()))}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Check approval
            </button>
            <button type="button" className="anc-button anc-button-small" onClick={() => setEditing("new")} disabled={editing === "new"}>
              <Plus size={16} aria-hidden="true" />
              New template
            </button>
          </>
        }
      />
      <Stats
        label="Template counts"
        items={[
          ["Templates", data.templates.length],
          ["Approved", count("approved")],
          ["Waiting for approval", count("waiting")],
          ["Rejected", count("rejected")]
        ]}
      />
      <p className="anc-field-help">In this sample, Check approval approves every waiting template straight away.</p>
      {editing === "new" && (
        <TemplateForm update={update} initial={{ name: "", category: "utility", language: "English", body: "" }} onDone={done} />
      )}
      {editingTemplate && (
        <TemplateForm key={editingTemplate.id} update={update} initial={editingTemplate} templateId={editingTemplate.id} onDone={done} />
      )}
      <Feedback feedback={feedback} />
      <div className="anc-table-card">
        <div className="anc-table-tools">
          <Filters
            label="Category"
            value={category}
            onChange={setCategory}
            options={[["all", "All"], ...templateCategories.map((item): [TemplateCategory, string] => [item, categoryNames[item]])]}
          />
          <div className="anc-fields anc-table-search">
            <label htmlFor="template-search">Search templates</label>
            <input id="template-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>
        {templates.length === 0 ? (
          <p className="anc-sample-empty">No templates match.</p>
        ) : (
          <table className="anc-table anc-social-table">
            <caption className="visually-hidden">Message templates</caption>
            <thead>
              <tr>
                <th scope="col">Template</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col">Message</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {templates.map((template) => (
                <tr key={template.id}>
                  <th scope="row">
                    {template.name}
                    <span className="anc-table-sub">{template.language}</span>
                  </th>
                  <td data-label="Category">{categoryNames[template.category]}</td>
                  <td data-label="Status">
                    <Pill tone={templateStatus[template.status].tone}>{templateStatus[template.status].text}</Pill>
                  </td>
                  <td data-label="Message">
                    {template.body}
                    {template.status === "rejected" && template.reason && <span className="anc-table-sub">Why: {template.reason}</span>}
                  </td>
                  <td data-label="Actions">
                    <span className="anc-row-actions">
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => setEditing(template.id)}
                      >
                        Edit<span className="visually-hidden"> {template.name}</span>
                      </button>
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => act((current) => deleteTemplate(current, template.id, new Date()))}
                      >
                        Delete<span className="visually-hidden"> {template.name}</span>
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ---------- WhatsApp flows ---------- */

function FlowForm({ update, onDone }: Pick<ViewProps, "update"> & { onDone: (note: string) => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(flowCategories[0]);
  const [fields, setFields] = useState<string[]>(["Name", "Service needed"]);
  const { act, feedback } = useAct(update);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = act((current) => addFlow(current, { name, category, fields }, new Date()));
    if (result && !result.error) onDone(`${name.trim().toLowerCase()} saved as a draft.`);
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="flow-form-title">
      <h3 id="flow-form-title">New flow</h3>
      <div className="anc-field-row">
        <div>
          <label htmlFor="flow-name">Name</label>
          <input
            id="flow-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="book_a_visit"
            maxLength={40}
            required
          />
        </div>
        <div>
          <label htmlFor="flow-category">Category</label>
          <select id="flow-category" value={category} onChange={(event) => setCategory(event.target.value)}>
            {flowCategories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="anc-choice">
        <legend>Questions in the form</legend>
        {flowFields.map((field) => (
          <label key={field}>
            <input
              type="checkbox"
              checked={fields.includes(field)}
              onChange={(event) =>
                setFields((current) => (event.target.checked ? [...current, field] : current.filter((item) => item !== field)))
              }
            />
            {field}
          </label>
        ))}
      </fieldset>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save as draft
        </button>
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => onDone("")}>
          Cancel
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

const flowStatus: Record<FlowStatus, { text: string; tone: "plain" | "ink" }> = {
  draft: { text: "Draft", tone: "plain" },
  published: { text: "Published", tone: "ink" },
  retired: { text: "Retired", tone: "plain" }
};

export function Flows({ data, update, headingRef }: HeadProps) {
  const now = new Date();
  const [filter, setFilter] = useState<FlowStatus | "all">("all");
  const [adding, setAdding] = useState(false);
  const [sendTo, setSendTo] = useState(data.contacts[0]?.id ?? "");
  const { act, say, feedback } = useAct(update);
  const flows = data.flows.filter((flow) => filter === "all" || flow.status === filter);
  const count = (status: FlowStatus) => data.flows.filter((flow) => flow.status === status).length;

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="WhatsApp flows"
        text="Short forms that open inside WhatsApp, like booking a visit. Answers come back to the chat and the session list."
        actions={
          <button type="button" className="anc-button anc-button-small" onClick={() => setAdding(true)} disabled={adding}>
            <Plus size={16} aria-hidden="true" />
            New flow
          </button>
        }
      />
      <Stats
        label="Flow counts"
        items={[
          ["Flows", data.flows.length],
          ["Published", count("published")],
          ["Drafts", count("draft")],
          ["Retired", count("retired")]
        ]}
      />
      {adding && (
        <FlowForm
          update={update}
          onDone={(note) => {
            setAdding(false);
            say(note);
          }}
        />
      )}
      <div className="anc-table-tools">
        <Filters
          label="Show flows"
          value={filter}
          onChange={setFilter}
          options={[
            ["all", "All"],
            ["draft", `Drafts (${count("draft")})`],
            ["published", `Published (${count("published")})`],
            ["retired", `Retired (${count("retired")})`]
          ]}
        />
        <div className="anc-fields anc-table-search">
          <label htmlFor="flow-send-to">Send flows to</label>
          <select id="flow-send-to" value={sendTo} onChange={(event) => setSendTo(event.target.value)}>
            {data.contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Feedback feedback={feedback} />
      {flows.length === 0 ? (
        <p className="anc-sample-empty">No flows here.</p>
      ) : (
        <ul className="anc-post-grid" aria-label="Flows">
          {flows.map((flow) => (
            <li key={flow.id} className="anc-lead-card">
              <span className="anc-inbox-row">
                <h3>{flow.name}</h3>
                <Pill tone={flowStatus[flow.status].tone}>{flowStatus[flow.status].text}</Pill>
              </span>
              <p className="anc-lead-meta">{flow.category}</p>
              <p>Asks: {flow.fields.join(", ")}</p>
              <div className="anc-lead-actions">
                {flow.status === "published" && (
                  <>
                    <button
                      type="button"
                      className="anc-button anc-button-small"
                      onClick={() => act((current) => sendFlow(current, flow.id, sendTo, new Date()))}
                    >
                      Send to {contactName(data, sendTo)}
                      <span className="visually-hidden"> ({flow.name})</span>
                    </button>
                    <button
                      type="button"
                      className="anc-button anc-button-small anc-button-ghost"
                      onClick={() => update((current) => setFlowStatus(current, flow.id, "retired", new Date()))}
                    >
                      Retire<span className="visually-hidden"> {flow.name}</span>
                    </button>
                  </>
                )}
                {flow.status === "draft" && (
                  <>
                    <button
                      type="button"
                      className="anc-button anc-button-small"
                      onClick={() => update((current) => setFlowStatus(current, flow.id, "published", new Date()))}
                    >
                      Publish<span className="visually-hidden"> {flow.name}</span>
                    </button>
                    <button
                      type="button"
                      className="anc-button anc-button-small anc-button-ghost"
                      onClick={() => act((current) => deleteFlow(current, flow.id, new Date()))}
                    >
                      Delete<span className="visually-hidden"> {flow.name}</span>
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="anc-howto">
        <p>
          <strong>Published flows can&apos;t be edited.</strong> Retire one and make a new version instead, as WhatsApp requires.
        </p>
      </div>
      <section className="anc-sample" aria-labelledby="sessions-title">
        <h3 id="sessions-title">Flow sessions</h3>
        <p className="anc-field-help">Every form sent, and the answers once it&apos;s filled in.</p>
        {data.sessions.length === 0 ? (
          <p className="anc-sample-empty">No flows sent yet.</p>
        ) : (
          <table className="anc-table anc-social-table">
            <caption className="visually-hidden">Flow sessions</caption>
            <thead>
              <tr>
                <th scope="col">Contact</th>
                <th scope="col">Flow</th>
                <th scope="col">Status</th>
                <th scope="col">Answers</th>
                <th scope="col">Sent</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((session) => (
                <tr key={session.id}>
                  <th scope="row">{contactName(data, session.contactId)}</th>
                  <td data-label="Flow">{flowById(data, session.flowId)?.name ?? "Deleted flow"}</td>
                  <td data-label="Status">
                    <Pill tone={session.status === "completed" ? "ink" : "plain"}>
                      {session.status === "completed" ? "Filled in" : "Sent"}
                    </Pill>
                  </td>
                  <td data-label="Answers">
                    {session.status === "completed" ? (
                      Object.entries(session.answers)
                        .map(([field, answer]) => `${field}: ${answer}`)
                        .join(", ")
                    ) : (
                      <button
                        type="button"
                        className="anc-button anc-button-small anc-button-ghost"
                        onClick={() => update((current) => completeSession(current, session.id, new Date()))}
                      >
                        Fill in as {contactName(data, session.contactId)}
                      </button>
                    )}
                  </td>
                  <td data-label="Sent">{when(session.createdAt, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

/* ---------- API setup ---------- */

function Connection({ data }: Pick<ViewProps, "data">) {
  return (
    <div className="anc-social-view">
      <Stats
        label="WhatsApp connection"
        items={[
          ["Status", data.accounts.whatsapp.connected ? "Sample only" : "Disconnected"],
          ["Number", data.accounts.whatsapp.label],
          ["Approved templates", data.templates.filter((template) => template.status === "approved").length]
        ]}
      />
      <div className="anc-admin-columns">
        <section className="anc-sample" aria-labelledby="setup-keys">
          <h3 id="setup-keys">Keys and webhook</h3>
          <dl className="anc-key-list">
            <div>
              <dt>Access token</dt>
              <dd>Kept on the server in a real build. Never shown in the browser.</dd>
            </div>
            <div>
              <dt>Phone number ID and business account ID</dt>
              <dd>Copied from your Meta app when we set it up.</dd>
            </div>
            <div>
              <dt>Webhook</dt>
              <dd>Points at your CRM, so new messages arrive in Live chat straight away.</dd>
            </div>
          </dl>
          <p className="anc-field-help">This sample asks for no keys and isn&apos;t linked to any number.</p>
        </section>
        <section className="anc-sample" aria-labelledby="setup-steps">
          <h3 id="setup-steps">How it&apos;s set up</h3>
          <ol className="anc-steps-list">
            <li>We use your Meta app, or create one with you.</li>
            <li>We add WhatsApp to it and link your business number.</li>
            <li>We save the keys on the server and point the webhook at your CRM.</li>
          </ol>
        </section>
      </div>
    </div>
  );
}

function OptIns({ data, update }: Pick<ViewProps, "data" | "update">) {
  const [list, setList] = useState<"out" | "in">("out");
  const [contactId, setContactId] = useState(data.contacts[0]?.id ?? "");
  const shown = data.contacts.filter((contact) => (list === "out" ? contact.optedOut : contact.optedIn));
  const toggle = (optInOnly: boolean) => update((current) => updateSettings(current, { ...current.settings, optInOnly }, new Date()));

  return (
    <section className="anc-sample anc-fields" aria-labelledby="optin-title">
      <h3 id="optin-title">Opt-in and opt-out</h3>
      <p className="anc-field-help">
        Contacts who reply STOP are never sent templates until they reply START. Contacts who write to you count as opted in.
      </p>
      <label className="anc-check">
        <input type="checkbox" checked={data.settings.optInOnly} onChange={(event) => toggle(event.target.checked)} />
        Only send templates to contacts who opted in
      </label>
      <p className="anc-field-help">Off: templates go to everyone who hasn&apos;t opted out.</p>
      <Filters
        label="Show"
        value={list}
        onChange={setList}
        options={[
          ["out", `Opted out (${data.contacts.filter((contact) => contact.optedOut).length})`],
          ["in", `Opted in (${data.contacts.filter((contact) => contact.optedIn).length})`]
        ]}
      />
      {shown.length === 0 ? (
        <p className="anc-sample-empty">Nobody here yet.</p>
      ) : (
        <ul className="anc-lead-tags" aria-label={list === "out" ? "Opted out" : "Opted in"}>
          {shown.map((contact) => (
            <li key={contact.id}>
              <Pill>{contact.name}</Pill>
            </li>
          ))}
        </ul>
      )}
      <div className="anc-field-row">
        <div>
          <label htmlFor="opt-contact">Contact</label>
          <select id="opt-contact" value={contactId} onChange={(event) => setContactId(event.target.value)}>
            {data.contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="anc-form-actions">
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => update((current) => setOptStatus(current, contactId, "in", new Date()))}
        >
          Opt in
        </button>
        <button
          type="button"
          className="anc-button anc-button-small anc-button-ghost"
          onClick={() => update((current) => setOptStatus(current, contactId, "out", new Date()))}
        >
          Opt out
        </button>
      </div>
    </section>
  );
}

function AwayMessage({ data, update }: Pick<ViewProps, "data" | "update">) {
  const [settings, setSettings] = useState<WhatsAppSettings>(data.settings);
  const { say, feedback } = useAct(update);
  const setDay = (index: number, change: Partial<WhatsAppSettings["hours"][number]>) =>
    setSettings((current) => ({ ...current, hours: current.hours.map((day, item) => (item === index ? { ...day, ...change } : day)) }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update((current) => updateSettings(current, { ...settings, optInOnly: current.settings.optInOnly }, new Date()));
    say("Saved.");
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="away-title">
      <h3 id="away-title">Away message and opening hours</h3>
      <label className="anc-check">
        <input type="checkbox" checked={settings.awayOn} onChange={(event) => setSettings({ ...settings, awayOn: event.target.checked })} />
        Reply on its own when customers write outside opening hours
      </label>
      <label htmlFor="away-text">Away message</label>
      <textarea
        id="away-text"
        value={settings.awayText}
        onChange={(event) => setSettings({ ...settings, awayText: event.target.value })}
        rows={2}
        maxLength={300}
      />
      <fieldset className="anc-hours">
        <legend>Opening hours</legend>
        {settings.hours.map((day, index) => (
          <div key={day.day} className="anc-hours-row">
            <label className="anc-check">
              <input type="checkbox" checked={day.open} onChange={(event) => setDay(index, { open: event.target.checked })} />
              {weekDays[index]}
            </label>
            <label className="visually-hidden" htmlFor={`hours-from-${index}`}>
              {weekDays[index]} opens at
            </label>
            <input
              id={`hours-from-${index}`}
              type="time"
              value={day.from}
              disabled={!day.open}
              onChange={(event) => setDay(index, { from: event.target.value })}
            />
            <span aria-hidden="true">to</span>
            <label className="visually-hidden" htmlFor={`hours-to-${index}`}>
              {weekDays[index]} closes at
            </label>
            <input
              id={`hours-to-${index}`}
              type="time"
              value={day.to}
              disabled={!day.open}
              onChange={(event) => setDay(index, { to: event.target.value })}
            />
          </div>
        ))}
      </fieldset>
      <label htmlFor="reply-within">Mark a chat &quot;Reply due&quot; after (minutes)</label>
      <input
        id="reply-within"
        type="number"
        min={5}
        max={1440}
        inputMode="numeric"
        value={settings.replyWithinMinutes}
        onChange={(event) => setSettings({ ...settings, replyWithinMinutes: Number(event.target.value) })}
      />
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

const checkMarks: Record<Check["status"], string> = { passed: "Passed", warning: "Warning", failed: "Failed", skipped: "Skipped" };

function ConnectionCheck({ data }: Pick<ViewProps, "data">) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const count = (status: Check["status"]) => checks?.filter((check) => check.status === status).length ?? 0;
  return (
    <section className="anc-sample" aria-labelledby="check-title">
      <h3 id="check-title">Connection check</h3>
      <p className="anc-field-help">Checks the setup and says exactly what to fix, most serious first.</p>
      <div className="anc-form-actions">
        <button type="button" className="anc-button anc-button-small" onClick={() => setChecks(runWhatsAppChecks(data))}>
          {checks ? "Run it again" : "Run the check"}
        </button>
      </div>
      <div role="status">
        {checks && (
          <>
            <p className="anc-lead-tags anc-check-summary">
              <Pill tone="ink">{count("passed")} passed</Pill>
              <Pill>{count("warning")} warnings</Pill>
              <Pill tone={count("failed") ? "red" : "plain"}>{count("failed")} failed</Pill>
              <Pill>{count("skipped")} skipped</Pill>
            </p>
            <ul className="anc-rows anc-checks">
              {checks.map((check) => (
                <li key={check.id} className={`is-${check.status}`}>
                  <div>
                    <strong>
                      {checkMarks[check.status]}: {check.title}
                    </strong>
                    <span>{check.detail}</span>
                    {check.fix && (
                      <span className="anc-check-fix">
                        <strong>How to fix:</strong> {check.fix}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function MessageLog({ data }: Pick<ViewProps, "data">) {
  const [level, setLevel] = useState<"all" | "error">("all");
  const entries = data.log.filter((entry) => entry.area === "whatsapp" && (level === "all" || entry.level === "error"));
  return (
    <section className="anc-sample" aria-labelledby="log-title">
      <h3 id="log-title">Message log</h3>
      <p className="anc-field-help">Every send, campaign and auto-reply, with the reason when something fails.</p>
      <Filters
        label="Show"
        value={level}
        onChange={setLevel}
        options={[
          ["all", "Everything"],
          ["error", "Problems only"]
        ]}
      />
      {entries.length === 0 ? (
        <p className="anc-sample-empty">Nothing logged here.</p>
      ) : (
        <ol className="anc-rows anc-activity">
          {entries.map((entry) => (
            <li key={entry.id}>
              <time dateTime={entry.at}>{when(entry.at)}</time>
              <span>
                {entry.level === "error" && <Pill tone="red">Problem</Pill>} {entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function ApiSetup({ data, update, headingRef }: HeadProps) {
  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="API setup"
        text="The WhatsApp connection, opt-outs, the away message, a connection check and the message log."
      />
      <Tabs
        label="API setup"
        tabs={[
          { id: "connection", label: "Connection", content: <Connection data={data} /> },
          { id: "optin", label: "Opt-in and opt-out", content: <OptIns data={data} update={update} /> },
          { id: "away", label: "Away message", content: <AwayMessage data={data} update={update} /> },
          { id: "check", label: "Connection check", content: <ConnectionCheck data={data} /> },
          { id: "log", label: "Message log", content: <MessageLog data={data} /> }
        ]}
      />
    </div>
  );
}
