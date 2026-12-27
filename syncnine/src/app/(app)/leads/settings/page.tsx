import type { Metadata } from "next";
import Link from "next/link";
import {
  addLeadLinkAction,
  deleteLeadLinkAction,
  saveLeadSettingsAction,
  toggleLeadLinkAction
} from "@/app/actions/leads";
import { ActionForm } from "@/components/ActionForm";
import { CopyText } from "@/components/CopyText";
import { AssignFields } from "@/components/leads/AssignFields";
import { LinkQr } from "@/components/leads/LinkQr";
import { Empty, Notice, Pill, ViewHead } from "@/components/ui";
import type { WhatsAppDetails } from "@/lib/connections";
import { getLeadSettings } from "@/lib/lead-settings";
import { defaultStageNames, leadStages, linkMessage, linkUrl } from "@/lib/leads";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lead settings" };

const ghost = "anc-button anc-button-small anc-button-ghost";

export default async function Page() {
  await requireAdmin();
  const [leadSettings, supabase] = await Promise.all([getLeadSettings(), staffClient()]);
  const [{ data: links }, { data: team }, { data: whatsapp }] = await Promise.all([
    supabase
      .from("lead_links")
      .select("id, name, code, message, active, leads(count)")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("staff").select("user_id, name").order("name"),
    supabase.from("connections").select("connected, details").eq("kind", "whatsapp").maybeSingle()
  ]);
  const list = (links ?? []) as unknown as {
    id: string;
    name: string;
    code: string;
    message: string;
    active: boolean;
    leads: { count: number }[];
  }[];
  const phone = whatsapp?.connected ? ((whatsapp.details as WhatsAppDetails).displayPhone ?? "") : "";
  const people = (team ?? []).map((member) => ({ id: member.user_id as string, name: member.name as string }));

  return (
    <div className="anc-social-view">
      <ViewHead title="Lead settings" text="Stage names, who gets new leads, follow-up dates and your lead links." />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="lead-rules">
          <h2 id="lead-rules">New leads</h2>
          <ActionForm action={saveLeadSettingsAction} submit="Save">
            <AssignFields
              assign={leadSettings.assign}
              assignee={leadSettings.assignee}
              turns={leadSettings.turns}
              team={people}
            />
            <label htmlFor="follow-up-days">Follow up after (days)</label>
            <input
              id="follow-up-days"
              name="follow_up_days"
              type="number"
              min={0}
              max={60}
              defaultValue={leadSettings.followUpDays ?? ""}
            />
            <p className="anc-field-help">0 is the same day. Leave it empty to set no date.</p>
            <fieldset>
              <legend>Stage names</legend>
              {leadStages.map((stage) => (
                <div key={stage} className="anc-inline-field">
                  <label htmlFor={`stage-${stage}`}>{defaultStageNames[stage]}</label>
                  <input
                    id={`stage-${stage}`}
                    name={`stage_${stage}`}
                    maxLength={24}
                    required
                    defaultValue={leadSettings.stageNames[stage]}
                  />
                </div>
              ))}
            </fieldset>
          </ActionForm>
        </section>
        <section className="anc-box" aria-labelledby="lead-ways">
          <h2 id="lead-ways">How leads come in</h2>
          <dl className="anc-key-list">
            <div>
              <dt>Forms</dt>
              <dd>
                Every completed lead or booking form.{" "}
                <Link className="anc-inline-link" href="/whatsapp/flows">
                  WhatsApp flows
                </Link>
              </dd>
            </div>
            <div>
              <dt>Keywords</dt>
              <dd>
                Turn on &quot;Save as a lead&quot; in a rule:{" "}
                <Link className="anc-inline-link" href="/whatsapp/rules">
                  WhatsApp
                </Link>
                ,{" "}
                <Link className="anc-inline-link" href="/instagram/rules">
                  Instagram
                </Link>
                ,{" "}
                <Link className="anc-inline-link" href="/facebook/rules">
                  Facebook
                </Link>
              </dd>
            </div>
            <div>
              <dt>Lead links and QR codes</dt>
              <dd>Everyone who sends the message from a link below.</dd>
            </div>
            <div>
              <dt>Ads that open WhatsApp</dt>
              <dd>Everyone who writes after tapping one. The ad is saved with the lead.</dd>
            </div>
            <div>
              <dt>Your team</dt>
              <dd>Tick Lead in a chat, or add someone on the Leads page.</dd>
            </div>
          </dl>
        </section>
      </div>
      <section className="anc-box" aria-labelledby="lead-links">
        <h2 id="lead-links">Lead links and QR codes</h2>
        <p className="anc-field-help">
          Each link opens WhatsApp with a ready message. Put it in your Instagram bio, or print its QR code on posters
          and tables. The code in the message tells you which link worked, so customers should leave it in.
        </p>
        {!phone && (
          <Notice href="/whatsapp/setup" link="Open API setup">
            Connect WhatsApp to get links and QR codes.
          </Notice>
        )}
        {list.length === 0 ? (
          <Empty>No lead links yet. Make one below.</Empty>
        ) : (
          <ul className="anc-rows">
            {list.map((link) => {
              const count = link.leads[0]?.count ?? 0;
              return (
                <li key={link.id}>
                  <div>
                    <span>
                      <strong>{link.name}</strong> {link.active ? <Pill tone="ink">On</Pill> : <Pill>Off</Pill>}{" "}
                      <Pill>
                        {count} {count === 1 ? "lead" : "leads"}
                      </Pill>
                    </span>
                    <span>{linkMessage(link.message, link.code)}</span>
                    {phone && (
                      <CopyText label={`Link for ${link.name}`} value={linkUrl(phone, link.message, link.code)} />
                    )}
                  </div>
                  <div className="anc-row-actions">
                    {phone && link.active && <LinkQr name={link.name} url={linkUrl(phone, link.message, link.code)} />}
                    <ActionForm
                      action={toggleLeadLinkAction}
                      className="anc-row-actions"
                      submit={link.active ? "Turn off" : "Turn on"}
                      buttonClass={ghost}
                    >
                      <input type="hidden" name="link" value={link.id} />
                      <input type="hidden" name="active" value={link.active ? "false" : "true"} />
                    </ActionForm>
                    <ActionForm
                      action={deleteLeadLinkAction}
                      className="anc-row-actions"
                      submit="Delete"
                      busy="Deleting..."
                      buttonClass={ghost}
                      confirm={`Delete the link ${link.name}? QR codes already printed still open WhatsApp but stop adding leads. Leads it brought stay.`}
                    >
                      <input type="hidden" name="link" value={link.id} />
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <h3 id="new-link">New lead link</h3>
        <ActionForm action={addLeadLinkAction} submit="Make the link" busy="Making..." resetOnDone>
          <label htmlFor="link-name">Where it goes</label>
          <input id="link-name" name="name" maxLength={60} required autoComplete="off" placeholder="Instagram bio" />
          <label htmlFor="link-message">Ready message</label>
          <input
            id="link-message"
            name="message"
            maxLength={300}
            required
            autoComplete="off"
            defaultValue="Hi, I'd like to know more."
          />
          <p className="anc-field-help">SyncNine adds a short code at the end, like (Ref K7P2M).</p>
        </ActionForm>
      </section>
    </div>
  );
}
