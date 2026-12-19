import { invoicesForDay } from "@/lib/admin-data";
import { csvRow, indiaDate, rupeesCell } from "@/lib/billing";
import { gstSplit, paidViaText } from "@/lib/payments";
import { canManage, type StaffRole, verifiedStaffClaims } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

function refuse(status: number, text: string) {
  return new Response(text, { status, headers: { "Cache-Control": "no-store" } });
}

/** One day's bills as a spreadsheet, for owners and managers. ?day=YYYY-MM-DD, India time; today by default. */
export async function GET(request: Request) {
  const supabase = await staffClient();
  const userId = (await verifiedStaffClaims(supabase))?.sub;
  if (!userId) return refuse(403, "Not allowed");
  const { data: staff } = await supabase.from("staff").select("role").eq("user_id", userId).maybeSingle();
  if (!staff || !canManage(staff.role as StaffRole)) return refuse(403, "Not allowed");

  const day = new URL(request.url).searchParams.get("day") ?? indiaDate(new Date());
  let invoices: Awaited<ReturnType<typeof invoicesForDay>>;
  try {
    invoices = await invoicesForDay(day);
  } catch {
    return refuse(500, "Couldn't build the list");
  }
  if (!invoices) return refuse(400, "Choose a valid date");

  const { data: settings } = await supabase.from("settings").select("tax_label").single();
  const taxLabel = settings?.tax_label ?? "GST";
  const rows = [
    csvRow([
      "bill_number",
      "date",
      "time",
      "type",
      "place",
      "guest",
      "subtotal",
      "discount",
      "taxable",
      "tax_rate",
      "cgst",
      "sgst",
      "tax",
      "room_nights",
      "room_rate",
      "room_charge",
      "room_tax_rate",
      "room_cgst",
      "room_sgst",
      "room_tax",
      "total",
      "paid_via",
      "voided",
      "void_reason"
    ])
  ];
  for (const invoice of [...invoices].reverse()) {
    const at = new Date(invoice.created_at);
    const split = invoice.tax_percent === null ? null : gstSplit(invoice.tax_paise, invoice.tax_percent, taxLabel);
    const room = invoice.room_charge_paise > 0;
    const roomSplit =
      room && invoice.room_tax_percent !== null
        ? gstSplit(invoice.room_tax_paise, invoice.room_tax_percent, taxLabel)
        : null;
    rows.push(
      csvRow([
        invoice.number,
        indiaDate(at),
        new Date(at.getTime() + 330 * 60_000).toISOString().slice(11, 16),
        invoice.kind === "stay" ? "room checkout" : invoice.kind === "table" ? "table bill" : "single order",
        invoice.place_label,
        invoice.guest_name,
        rupeesCell(invoice.subtotal_paise),
        rupeesCell(invoice.discount_paise),
        rupeesCell(invoice.subtotal_paise - invoice.discount_paise),
        invoice.tax_percent === null ? "" : String(invoice.tax_percent),
        split ? rupeesCell(split.cgst) : "",
        split ? rupeesCell(split.sgst) : "",
        rupeesCell(invoice.tax_paise),
        room ? invoice.room_nights : "",
        room && invoice.room_rate_paise !== null ? rupeesCell(invoice.room_rate_paise) : "",
        room ? rupeesCell(invoice.room_charge_paise) : "",
        room && invoice.room_tax_percent !== null ? String(invoice.room_tax_percent) : "",
        roomSplit ? rupeesCell(roomSplit.cgst) : "",
        roomSplit ? rupeesCell(roomSplit.sgst) : "",
        room ? rupeesCell(invoice.room_tax_paise) : "",
        rupeesCell(invoice.total_paise),
        paidViaText(invoice.paid_via),
        invoice.voided_at ? "yes" : "",
        invoice.void_reason
      ])
    );
  }

  return new Response(`${rows.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bills-${day}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
