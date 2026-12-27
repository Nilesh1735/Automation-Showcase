import { allRows } from "@/lib/answers";
import { csvRows } from "@/lib/csv";
import { isUuid } from "@/lib/forms";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

/** One campaign's report: each number, its status and any error. Owners and admins only. */
export async function GET(request: Request) {
  if (!(await staffWithRole("admin"))) return new Response("Forbidden", { status: 403 });
  const id = new URL(request.url).searchParams.get("id");
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const db = serviceClient();
  const { data: campaign } = await db.from("campaigns").select("name").eq("id", id).maybeSingle();
  if (!campaign) return new Response("Not found", { status: 404 });
  // A campaign has at most 10,000 people.
  const rows = await allRows(
    (from, to) =>
      db
        .from("campaign_recipients")
        .select("phone, name, status, error, sent_at")
        .eq("campaign_id", id)
        .order("id")
        .range(from, to),
    10
  );
  if (!rows) return new Response("The report couldn't be read. Please try again.", { status: 503 });
  const body = csvRows([
    ["Number", "Name", "Status", "Error", "Sent at"],
    ...rows.map((row) => [row.phone, row.name, row.status, row.error, row.sent_at])
  ]);
  const file =
    campaign.name
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "campaign";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}-report.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
