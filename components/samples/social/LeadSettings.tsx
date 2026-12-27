"use client";

import { type FormEvent, type Ref, useEffect, useState } from "react";
import { Feedback, Pill, useAct, ViewHead, type ViewId, type ViewProps } from "@/components/samples/social/shared";
import {
  addLeadLink,
  defaultStageNames,
  deleteLeadLink,
  type LeadAssign,
  type LeadLink,
  leadStages,
  linkMessage,
  linkUrl,
  saveLeadSettings,
  toggleLeadLink
} from "@/lib/samples/social-leads";

type HeadProps = ViewProps & { headingRef: Ref<HTMLHeadingElement> };

const ghost = "anc-button anc-button-small anc-button-ghost";

/** A lead link's QR code. The package that draws it loads only when a link is shown. */
function LinkQr({ link }: { link: LeadLink }) {
  const [image, setImage] = useState("");
  const url = linkUrl(link);
  useEffect(() => {
    let current = true;
    import("qrcode")
      .then(({ default: qr }) => qr.toDataURL(url, { width: 672, margin: 2, errorCorrectionLevel: "M" }))
      .then(
        (data) => {
          if (current) setImage(data);
        },
        () => undefined
      );
    return () => {
      current = false;
    };
  }, [url]);
  if (!image) return null;
  return (
    <>
      <img className="anc-qr" src={image} alt={`QR code for ${link.name}`} width={168} height={168} />
      <a className={ghost} href={image} download={`${link.code.toLowerCase()}-qr.png`}>
        Download QR code<span className="visually-hidden"> for {link.name}</span>
      </a>
    </>
  );
}

const assignChoices: [LeadAssign, string][] = [
  ["nobody", "Nobody, the team picks"],
  ["person", "One person"],
  ["turns", "The team in turn"]
];

function NewLeads({ data, update }: Pick<ViewProps, "data" | "update">) {
  const saved = data.leadSettings;
  const { act, feedback } = useAct(update);
  const [assign, setAssign] = useState(saved.assign);
  const [assignee, setAssignee] = useState(saved.assignee || (data.team[0]?.id ?? ""));
  const [days, setDays] = useState(saved.followUpDays === null ? "" : String(saved.followUpDays));
  const [names, setNames] = useState(saved.stageNames);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const followUpDays = days.trim() === "" ? null : Number(days);
    act((current) => saveLeadSettings(current, { stageNames: names, assign, assignee, followUpDays }, new Date()));
  };

  return (
    <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="new-leads-title">
      <h3 id="new-leads-title">New leads</h3>
      <fieldset className="anc-choice">
        <legend>Who gets new leads</legend>
        {assignChoices.map(([id, label]) => (
          <label key={id}>
            <input type="radio" name="lead-assign" checked={assign === id} onChange={() => setAssign(id)} />
            {label}
          </label>
        ))}
      </fieldset>
      {assign === "person" && (
        <>
          <label htmlFor="lead-assign-person">Person</label>
          <select id="lead-assign-person" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
            {data.team.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </>
      )}
      <p className="anc-field-help">Someone who already handles the person&apos;s chat keeps the lead.</p>
      <label htmlFor="lead-days">Follow up after (days)</label>
      <input
        id="lead-days"
        type="number"
        min={0}
        max={60}
        inputMode="numeric"
        value={days}
        onChange={(event) => setDays(event.target.value)}
        aria-describedby="lead-days-help"
      />
      <p className="anc-field-help" id="lead-days-help">
        0 is the same day. Leave it empty to set no date.
      </p>
      <fieldset className="anc-stage-names">
        <legend>Stage names</legend>
        {leadStages.map((stage) => (
          <div key={stage} className="anc-inline-field">
            <label htmlFor={`stage-name-${stage}`}>{defaultStageNames[stage]}</label>
            <input
              id={`stage-name-${stage}`}
              value={names[stage]}
              onChange={(event) => setNames((current) => ({ ...current, [stage]: event.target.value }))}
              maxLength={24}
              required
            />
          </div>
        ))}
      </fieldset>
      <div className="anc-form-actions">
        <button type="submit" className="anc-button anc-button-small">
          Save
        </button>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

const ways: { name: string; text: string; views: [ViewId, string][] }[] = [
  { name: "Forms", text: "Every completed lead or booking form.", views: [["wa-flows", "WhatsApp flows"]] },
  {
    name: "Keywords",
    text: 'Tick "Save as a lead" in a rule.',
    views: [
      ["wa-rules", "WhatsApp rules"],
      ["ig-rules", "Instagram rules"],
      ["fb-rules", "Facebook rules"]
    ]
  },
  { name: "Lead links and QR codes", text: "Everyone who sends the message from a link below.", views: [] },
  { name: "Ads that open WhatsApp", text: "Everyone who writes after tapping one. The ad is saved with the lead.", views: [] },
  { name: "Your team", text: "Mark someone as a lead in a chat, or add them on the Leads page.", views: [["leads", "Leads"]] }
];

export function LeadSettings({ data, update, go, headingRef }: HeadProps) {
  const { act, feedback } = useAct(update);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("Hi, I'd like to book a visit.");

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = act((current) => addLeadLink(current, { name, message }, new Date()));
    if (!result?.error) setName("");
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Lead settings"
        text="Stage names, who gets new leads, follow-up dates and your lead links."
      />
      <div className="anc-social-pair">
        <NewLeads data={data} update={update} />
        <section className="anc-sample" aria-labelledby="lead-ways">
          <h3 id="lead-ways">How leads come in</h3>
          <dl className="anc-key-list">
            {ways.map((way) => (
              <div key={way.name}>
                <dt>{way.name}</dt>
                <dd>
                  {way.text}
                  {way.views.map(([view, label], index) => (
                    <span key={view}>
                      {index ? ", " : " "}
                      <button type="button" className="anc-inline-button" onClick={() => go(view)}>
                        {label}
                      </button>
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="anc-sample" aria-labelledby="lead-links">
        <h3 id="lead-links">Lead links and QR codes</h3>
        <p className="anc-field-help">
          Each link opens WhatsApp with a ready message, for your Instagram bio, a poster or a table card. The code in the message says
          which link worked. This sample has no number, so its QR codes open WhatsApp with only the message.
        </p>
        {data.leadLinks.length === 0 ? (
          <p className="anc-sample-empty">No lead links yet. Make one below.</p>
        ) : (
          <ul className="anc-rows" aria-label="Lead links">
            {data.leadLinks.map((link) => {
              const count = data.leads.filter((lead) => lead.source === "link" && lead.sourceDetail === link.name).length;
              return (
                <li key={link.id}>
                  <div>
                    <strong>{link.name}</strong>
                    <span>{linkMessage(link)}</span>
                    <span>
                      {count} {count === 1 ? "lead" : "leads"}
                    </span>
                  </div>
                  <Pill tone={link.active ? "ink" : "plain"}>{link.active ? "On" : "Off"}</Pill>
                  <span className="anc-row-actions anc-link-actions">
                    {link.active && <LinkQr link={link} />}
                    <button type="button" className={ghost} onClick={() => update((current) => toggleLeadLink(current, link.id))}>
                      {link.active ? "Turn off" : "Turn on"}
                      <span className="visually-hidden"> {link.name}</span>
                    </button>
                    <button type="button" className={ghost} onClick={() => update((current) => deleteLeadLink(current, link.id))}>
                      Delete<span className="visually-hidden"> {link.name}</span>
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <form className="anc-fields" onSubmit={onAdd} aria-labelledby="new-link">
          <h4 id="new-link">New lead link</h4>
          <div className="anc-field-row">
            <div>
              <label htmlFor="link-name">Where it goes</label>
              <input
                id="link-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                required
                placeholder="Reception desk"
                autoComplete="off"
              />
            </div>
            <div>
              <label htmlFor="link-message">Ready message</label>
              <input
                id="link-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={200}
                required
                autoComplete="off"
              />
            </div>
          </div>
          <div className="anc-form-actions">
            <button type="submit" className="anc-button anc-button-small">
              Make the link
            </button>
          </div>
          <Feedback feedback={feedback} />
        </form>
      </section>
    </div>
  );
}
