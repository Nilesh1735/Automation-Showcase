import Link from "next/link";
import { moveLeadAction } from "@/app/actions/leads";
import { ActionForm } from "@/components/ActionForm";
import { Pill } from "@/components/ui";
import { channelNames } from "@/lib/domain";
import { dateLabel, followUpState, leadName, leadSourceNames, nextStage, type StageNames } from "@/lib/leads";
import { chatHref, type LeadRow } from "@/lib/leads-query";

const ghost = "anc-button anc-button-small anc-button-ghost";

/** Overdue in red, today in ink, later ones plain. */
export function FollowUpPill({ date, today }: { date: string | null; today: string }) {
  const state = followUpState(date, today);
  if (state === "none") return null;
  return (
    <Pill tone={state === "overdue" ? "red" : state === "today" ? "ink" : "plain"}>
      {state === "overdue" ? "Overdue," : "Follow up"} {state === "today" ? "today" : dateLabel(date, today)}
    </Pill>
  );
}

/** One lead on the board. */
export function LeadCard({
  lead,
  names,
  today,
  person
}: {
  lead: LeadRow;
  names: StageNames;
  today: string;
  person: string;
}) {
  const name = leadName(lead);
  const chat = chatHref(lead);
  const next = nextStage(lead.stage);
  return (
    <li className="anc-lead-card">
      <h3>{name}</h3>
      {lead.need && <p className="anc-lead-need">{lead.need}</p>}
      <p className="anc-lead-meta">
        {[lead.channel ? channelNames[lead.channel] : "", lead.source_detail || leadSourceNames[lead.source]]
          .filter(Boolean)
          .join(", ")}
      </p>
      <p className="anc-lead-meta">
        {person || "Nobody yet"}
        {lead.enquiries > 1 ? `. Asked ${lead.enquiries} times` : ""}
      </p>
      {lead.stage === "lost" && <p className="anc-lead-meta">{lead.lost_reason}</p>}
      <div className="anc-lead-tags">
        <FollowUpPill date={lead.follow_up_on} today={today} />
      </div>
      <div className="anc-lead-actions">
        <Link className={ghost} href={`/leads/${lead.id}`}>
          Open
          <span className="visually-hidden"> {name}</span>
        </Link>
        {chat && (
          <Link className={ghost} href={chat}>
            Chat
            <span className="visually-hidden"> with {name}</span>
          </Link>
        )}
      </div>
      {next && (
        <ActionForm action={moveLeadAction} className="anc-lead-actions" busy="Moving...">
          <input type="hidden" name="lead" value={lead.id} />
          <input type="hidden" name="from" value={lead.stage} />
          <button type="submit" className={ghost}>
            Move to {names[next]}
            <span className="visually-hidden">: {name}</span>
          </button>
        </ActionForm>
      )}
    </li>
  );
}
