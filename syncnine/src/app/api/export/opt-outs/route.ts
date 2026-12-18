import { csvRows } from "@/lib/csv";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

/** The WhatsApp opt-out list as a CSV file. Owners and admins only. */
export async function GET() {
  if (!(await staffWithRole("admin"))) return new Response("Forbidden", { status: 403 });
  const { data } = await serviceClient()
    .from("contacts")
    .select("external_id, name, created_at")
    .eq("channel", "whatsapp")
    .eq("opted_out", true)
    .order("created_at", { ascending: false })
    .limit(50_000);
  const body = csvRows([
    ["Number", "Name", "First seen"],
    ...(data ?? []).map((row) => [row.external_id, row.name, row.created_at])
  ]);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="whatsapp-opt-outs.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
