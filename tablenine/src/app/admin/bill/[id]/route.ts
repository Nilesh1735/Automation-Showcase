import { staffBillPrintPath } from "@/lib/bill";
import { receiptPaperFrom } from "@/lib/receipt-print";
import { canFrontDesk, requireStaff } from "@/lib/staff";

/**
 * Owners, managers and the front desk: opens an order's bill and prints it on the roll the board's printer uses. The
 * order's access key is read on the server and never sits in the board.
 */
export async function GET(request: Request, { params }: RouteContext<"/admin/bill/[id]">) {
  const staff = await requireStaff();
  if (!canFrontDesk(staff.role))
    return new Response("Only the front desk and managers can print bills.", { status: 403 });
  const { id } = await params;
  const paper = receiptPaperFrom(new URL(request.url).searchParams.get("paper"));
  const path = /^[0-9a-f-]{36}$/.test(id) ? await staffBillPrintPath(id, paper) : null;
  if (!path) return new Response("This bill can't be found.", { status: 404 });
  return new Response(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
  });
}
