import type { Channel } from "@/lib/domain";
import type { LeadSource, LeadStage } from "@/lib/leads";

/** What the board, list and follow-ups read about a lead. */
export const leadColumns =
  "id, contact_id, channel, name, username, phone, source, source_detail, need, stage, lost_reason, assignee, follow_up_on, follow_up_note, enquiries, created_at, closed_at, contacts(conversations(id, channel))";

export type LeadRow = {
  id: string;
  contact_id: string | null;
  channel: Channel | null;
  name: string;
  username: string;
  phone: string;
  source: LeadSource;
  source_detail: string;
  need: string;
  stage: LeadStage;
  lost_reason: string;
  assignee: string | null;
  follow_up_on: string | null;
  follow_up_note: string;
  enquiries: number;
  created_at: string;
  closed_at: string | null;
  contacts: { conversations: { id: string; channel: Channel }[] } | null;
};

export const chatPaths: Record<Channel, string> = {
  whatsapp: "/whatsapp/chat",
  instagram: "/instagram/messages",
  facebook: "/facebook/messages"
};

/** Their chat, or "" for someone who only commented or was added by hand. */
export function chatHref(lead: Pick<LeadRow, "contacts">) {
  const chat = lead.contacts?.conversations?.[0];
  return chat ? `${chatPaths[chat.channel]}?c=${chat.id}` : "";
}
