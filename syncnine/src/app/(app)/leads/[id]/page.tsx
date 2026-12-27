import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addLeadNoteAction, deleteLeadAction, saveLeadAction } from "@/app/actions/leads";
import { ActionForm } from "@/components/ActionForm";
import { StageFields } from "@/components/leads/StageFields";
import { Empty, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { channelNames, dateKey } from "@/lib/domain";
import { isUuid } from "@/lib/forms";
import { getLeadSettings } from "@/lib/lead-settings";
import { dateLabel, leadName, leadSourceNames, safeStage } from "@/lib/leads";
import { chatHref, type LeadRow } from "@/lib/leads-query";
import { getSettings } from "@/lib/settings";
import { isAdminRole, requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lead" };

type Detail = LeadRow & {
  answers: Record<string, unknown>;
  ad: { id?: string; url?: string; headline?: string };
};
type EventRow = {
  id: number;
  kind: "created" | "enquiry" | "stage" | "assigned" | "follow_up" | "note";
  stage: string | null;
  body: string;
  actor: string | null;
  created_at: string;
};

export default async function Page(props: PageProps<"/leads/[id]">) {
  const [staff, { id }, query] = await Promise.all([requireStaff(), props.params, props.searchParams]);
  if (!isUuid(id)) notFound();
  const [settings, { stageNames }, supabase] = await Promise.all([getSettings(), getLeadSettings(), staffClient()]);
  const [{ data, error }, { data: eventRows }, { data: team }] = await Promise.all([
    supabase
      .from("leads")
      .select(
        "id, contact_id, channel, name, username, phone, source, source_detail, need, answers, ad, stage, lost_reason, assignee, follow_up_on, follow_up_note, enquiries, created_at, closed_at, contacts(conversations(id, channel))"
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("lead_events")
      .select("id, kind, stage, body, actor, created_at")
      .eq("lead_id", id)
      .order("id", { ascending: false })
      .limit(200),
    supabase.from("staff").select("user_id, name").order("name")
  ]);
  if (error) throw new Error(`SyncNine: a lead couldn't be read (${error.code}).`);
  if (!data) notFound();
  const lead = data as unknown as Detail;
  const events = (eventRows ?? []) as EventRow[];
  const people = new Map((team ?? []).map((member) => [member.user_id as string, member.name as string]));
  const now = new Date();
  const today = dateKey(now, settings.time_zone);
  const name = leadName(lead);
  const chat = chatHref(lead);
  const answers = Object.entries(lead.answers ?? {}).filter(([, value]) => value !== null && value !== "");
  const eventText = (event: EventRow) => {
    if (event.kind === "created") return event.body ? `Came in: ${event.body}` : "Came in";
    if (event.kind === "enquiry") return event.body ? `Asked again. ${event.body}` : "Asked again";
    if (event.kind === "stage") {
      const stage = safeStage(event.stage ?? "");
      return `Moved to ${stage ? stageNames[stage] : event.stage}${event.body ? `: ${event.body}` : ""}`;
    }
    if (event.kind === "assigned") return event.body ? `Assigned to ${event.body}` : "Assigned to nobody";
    if (event.kind === "follow_up") return `Follow-up set for ${dateLabel(event.body, today)}`;
    return event.body;
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        title={name}
        text={`${leadSourceNames[lead.source]}${lead.source_detail ? `: ${lead.source_detail}` : ""}. Came in ${when(lead.created_at, settings.time_zone, now)}.`}
        actions={
          chat ? (
            <Link className="anc-button anc-button-small" href={chat}>
              Open chat
            </Link>
          ) : lead.phone ? (
            <Link className="anc-button anc-button-small" href={`/whatsapp/direct?lead=${lead.id}`}>
              Message on WhatsApp
            </Link>
          ) : null
        }
      />
      <p>
        <Link className="anc-inline-link" href="/leads">
          All leads
        </Link>
      </p>
      {param(query.updated) === "1" && (
        <Notice>This person already had an open lead, so it was updated instead of adding another.</Notice>
      )}
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="lead-work">
          <h2 id="lead-work">Lead</h2>
          <ActionForm action={saveLeadAction} submit="Save">
            <input type="hidden" name="lead" value={lead.id} />
            <StageFields key={lead.stage} stage={lead.stage} names={stageNames} reason={lead.lost_reason} />
            <label htmlFor="lead-assignee">Assigned to</label>
            <select
              id="lead-assignee"
              name="assignee"
              defaultValue={lead.assignee ?? ""}
              key={`assignee-${lead.assignee ?? ""}`}
            >
              <option value="">Nobody yet</option>
              {(team ?? []).map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.name}
                </option>
              ))}
            </select>
            <div className="anc-field-row">
              <div>
                <label htmlFor="lead-follow-up">Follow-up date</label>
                <input
                  id="lead-follow-up"
                  name="follow_up_on"
                  type="date"
                  defaultValue={lead.follow_up_on ?? ""}
                  key={`follow-${lead.follow_up_on ?? ""}`}
                />
              </div>
              <div>
                <label htmlFor="lead-follow-note">Follow up about</label>
                <input
                  id="lead-follow-note"
                  name="follow_up_note"
                  maxLength={300}
                  defaultValue={lead.follow_up_note}
                  autoComplete="off"
                />
              </div>
            </div>
            <label htmlFor="lead-need">What they want</label>
            <textarea id="lead-need" name="need" rows={3} maxLength={500} defaultValue={lead.need} />
            <div className="anc-field-row">
              <div>
                <label htmlFor="lead-name">Name</label>
                <input id="lead-name" name="name" maxLength={120} defaultValue={lead.name} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="lead-phone">Number with country code</label>
                <input
                  id="lead-phone"
                  name="phone"
                  inputMode="tel"
                  maxLength={30}
                  defaultValue={lead.phone}
                  autoComplete="off"
                />
              </div>
            </div>
          </ActionForm>
        </section>
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="lead-from">
            <h2 id="lead-from">Where they came from</h2>
            <dl className="anc-key-list">
              <div>
                <dt>Source</dt>
                <dd>
                  {leadSourceNames[lead.source]}
                  {lead.source_detail ? `, ${lead.source_detail}` : ""}
                </dd>
              </div>
              {lead.channel && (
                <div>
                  <dt>Channel</dt>
                  <dd>{channelNames[lead.channel]}</dd>
                </div>
              )}
              {lead.username && (
                <div>
                  <dt>Username</dt>
                  <dd>@{lead.username}</dd>
                </div>
              )}
              {lead.enquiries > 1 && (
                <div>
                  <dt>Asked</dt>
                  <dd>{lead.enquiries} times</dd>
                </div>
              )}
              {lead.ad?.id && (
                <div>
                  <dt>Ad</dt>
                  <dd>
                    {lead.ad.url?.startsWith("https://") ? (
                      <a className="anc-inline-link" href={lead.ad.url} target="_blank" rel="noopener noreferrer">
                        {lead.ad.headline || "Open the ad"}
                      </a>
                    ) : (
                      lead.ad.headline
                    )}{" "}
                    Ad ID {lead.ad.id}
                  </dd>
                </div>
              )}
              {answers.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{String(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="anc-box" aria-labelledby="lead-notes">
            <h2 id="lead-notes">Notes and history</h2>
            <ActionForm action={addLeadNoteAction} submit="Add note" busy="Adding..." resetOnDone>
              <input type="hidden" name="lead" value={lead.id} />
              <label htmlFor="lead-note">Note</label>
              <textarea id="lead-note" name="note" rows={2} maxLength={2000} required />
            </ActionForm>
            {events.length === 0 ? (
              <Empty>Nothing yet.</Empty>
            ) : (
              <ol className="anc-rows">
                {events.map((event) => (
                  <li key={event.id}>
                    <div>
                      <span>
                        {event.kind === "note" && <Pill>Note</Pill>} {eventText(event)}
                      </span>
                      <span className="anc-table-sub">
                        {when(event.created_at, settings.time_zone, now)}
                        {event.actor && people.get(event.actor) ? `, ${people.get(event.actor)}` : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
      {isAdminRole(staff.role) && (
        <ActionForm
          action={deleteLeadAction}
          className="anc-row-actions"
          submit="Delete this lead"
          busy="Deleting..."
          buttonClass="anc-button anc-button-small anc-button-ghost"
          confirm={`Delete ${name} from your leads? Their notes and history go too, and this can't be undone. Their chat stays.`}
        >
          <input type="hidden" name="lead" value={lead.id} />
        </ActionForm>
      )}
    </div>
  );
}
