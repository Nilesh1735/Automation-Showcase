import { staffBillWhatsAppLink } from "@/lib/bill";
import { canManage, requireStaff } from "@/lib/staff";

/**
 * Managers only (kitchen staff never see guest numbers): opens WhatsApp with the guest's checked number and a short bill with its link, for staff to
 * send from their own WhatsApp. The number and the bill link are read on the server and never sit in the board.
 */
export async function GET(_request: Request, { params }: RouteContext<"/admin/bill-whatsapp/[id]">) {
  const staff = await requireStaff();
  if (!canManage(staff.role)) return new Response("Only managers can send bills.", { status: 403 });
  const { id } = await params;
  const link = /^[0-9a-f-]{36}$/.test(id) ? await staffBillWhatsAppLink(id) : null;
  if (!link) return new Response("This guest didn't add a WhatsApp number.", { status: 404 });
  return new Response(null, {
    status: 303,
    headers: { Location: link, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
  });
}
