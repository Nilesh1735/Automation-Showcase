import { allRows } from "@/lib/answers";
import { csvRows } from "@/lib/csv";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

/** The WhatsApp opt-out list as a CSV file. Owners and admins only. */
export async function GET() {
  if (!(await staffWithRole("admin"))) return new Response("Forbidden", { status: 403 });
  const db = serviceClient();
  const rows = await allRows(
    (from, to) =>
      db
        .from("contacts")
        .select("external_id, name, created_at")
        .eq("channel", "whatsapp")
        .eq("opted_out", true)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    // Workers Free allows 50 outside calls in one request.
    40
  );
  if (!rows) return new Response("The list couldn't be read. Please try again.", { status: 503 });
  const body = csvRows([
    ["Number", "Name", "First seen"],
    ...rows.map((row) => [row.external_id, row.name, row.created_at])
  ]);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="whatsapp-opt-outs.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
