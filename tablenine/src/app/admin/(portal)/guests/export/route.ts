import { verifiedStaffClaims } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

function cell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function forbidden() {
  return new Response("Not allowed", {
    status: 403,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function GET() {
  const supabase = await staffClient();
  const userId = (await verifiedStaffClaims(supabase))?.sub;
  if (!userId) return forbidden();
  const { data: staff } = await supabase.from("staff").select("role").eq("user_id", userId).maybeSingle();
  if (!staff || (staff.role !== "owner" && staff.role !== "manager")) return forbidden();

  const rows: string[] = ["phone,name,opted_in_at"];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("guests")
      .select("phone, name, opt_in_at")
      .eq("marketing_opt_in", true)
      .order("opt_in_at", { ascending: true })
      .order("id")
      .range(from, from + pageSize - 1);
    if (error)
      return new Response("Couldn't build the list", {
        status: 500,
        headers: { "Cache-Control": "no-store" }
      });
    for (const guest of data)
      rows.push([cell(guest.phone), cell(guest.name ?? ""), cell(guest.opt_in_at ?? "")].join(","));
    if (data.length < pageSize) break;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(`${rows.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="guests-offers-${stamp}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
