import { csvRows } from "@/lib/csv";
import { type Channel, channelNames } from "@/lib/domain";
import { getLeadSettings } from "@/lib/lead-settings";
import { answerSummary, type LeadSource, type LeadStage, leadSourceNames } from "@/lib/leads";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

/** Supabase answers at most 1,000 rows at a time, so the leads come in pages. */
const pageSize = 1000;
const maxPages = 20;

/** Every lead as a spreadsheet, newest first. Owners and admins only. */
export async function GET() {
  if (!(await staffWithRole("admin"))) return new Response("Forbidden", { status: 403 });
  const db = serviceClient();
  const [{ stageNames }, { data: team }] = await Promise.all([
    getLeadSettings(),
    db.from("staff").select("user_id, name")
  ]);
  const people = new Map((team ?? []).map((member) => [member.user_id as string, member.name as string]));
  const rows: unknown[][] = [
    [
      "Name",
      "Number",
      "Username",
      "Channel",
      "Source",
      "Source detail",
      "What they want",
      "Form answers",
      "Stage",
      "Lost because",
      "Assigned to",
      "Follow-up date",
      "Follow-up note",
      "Times asked",
      "Came in",
      "Closed"
    ]
  ];
  for (let page = 0; page < maxPages; page += 1) {
    const { data, error } = await db
      .from("leads")
      .select(
        "id, name, phone, username, channel, source, source_detail, need, answers, stage, lost_reason, assignee, follow_up_on, follow_up_note, enquiries, created_at, closed_at"
      )
      .order("created_at", { ascending: false })
      .order("id")
      .range(page * pageSize, (page + 1) * pageSize - 1);
    // Half a list that looks whole is worse than an error.
    if (error) return new Response("The leads couldn't be read. Please try again.", { status: 503 });
    for (const lead of data ?? []) {
      rows.push([
        lead.name,
        lead.phone,
        lead.username,
        lead.channel ? channelNames[lead.channel as Channel] : "",
        leadSourceNames[lead.source as LeadSource],
        lead.source_detail,
        lead.need,
        answerSummary((lead.answers ?? {}) as Record<string, unknown>, 5000),
        stageNames[lead.stage as LeadStage],
        lead.lost_reason,
        lead.assignee ? (people.get(lead.assignee) ?? "") : "",
        lead.follow_up_on,
        lead.follow_up_note,
        lead.enquiries,
        lead.created_at,
        lead.closed_at
      ]);
    }
    if ((data ?? []).length < pageSize) break;
  }
  return new Response(csvRows(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="leads.csv"',
      "Cache-Control": "no-store"
    }
  });
}
