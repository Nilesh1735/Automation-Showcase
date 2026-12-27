import "server-only";
import type { Channel } from "@/lib/domain";
import type { LeadSource } from "@/lib/leads";
import { addLog } from "@/lib/logs";
import { serviceClient } from "@/lib/supabase/server";

type Person =
  | { contactId: string }
  /** Someone who only commented: they have no chat yet. */
  | { channel: Channel; externalId: string; username?: string }
  /** Added by hand. */
  | { phone: string };

export type LeadInput = Person & {
  source: LeadSource;
  name?: string;
  detail?: string;
  need?: string;
  answers?: Record<string, string>;
  ad?: Record<string, string>;
  linkCode?: string;
  actor?: string;
  /** Leave out to follow the lead settings; "" for nobody. */
  assignee?: string;
  followUpOn?: string;
};

export type CapturedLead = { id: string; created: boolean; assignee: string | null };

const newLeadText: Record<LeadSource, string> = {
  form: "A completed form",
  keyword: "A keyword rule",
  link: "A lead link",
  ad: "An ad",
  chat: "A chat marked by the team",
  manual: "A team member"
};

/**
 * Adds a lead, or updates the person's open one, in one database call (capture_lead). A lead that can't be saved is
 * logged and never stops the message it came with. Null when nothing was saved, such as a link code nobody made.
 */
export async function captureLead(lead: LeadInput, channel?: Channel): Promise<CapturedLead | null> {
  const { data, error } = await serviceClient().rpc("capture_lead", {
    p_lead: {
      source: lead.source,
      ...("contactId" in lead ? { contact_id: lead.contactId } : {}),
      ...("externalId" in lead
        ? { channel: lead.channel, external_id: lead.externalId, username: lead.username ?? "" }
        : {}),
      ...("phone" in lead ? { phone: lead.phone } : {}),
      ...(lead.linkCode === undefined ? {} : { link_code: lead.linkCode }),
      ...(lead.assignee === undefined ? {} : { assignee: lead.assignee }),
      name: lead.name ?? "",
      detail: lead.detail ?? "",
      need: lead.need ?? "",
      answers: lead.answers ?? {},
      ad: lead.ad ?? {},
      actor: lead.actor ?? "",
      follow_up_on: lead.followUpOn ?? ""
    }
  });
  if (error) {
    await addLog("leads", `A lead couldn't be saved: ${error.message}`, { channel, level: "error" });
    return null;
  }
  const saved = (data as CapturedLead | null) ?? null;
  if (saved?.created) await addLog("leads", `${newLeadText[lead.source]} added a lead.`, { channel });
  return saved;
}
