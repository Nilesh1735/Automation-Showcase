import { billPdf } from "@/lib/bill-pdf";
import { billPdfInput, guestBill } from "@/lib/guest-bill";

/** The guest's bill as a PDF download, opened with the order's access key like the bill page. */
export async function GET(request: Request, { params }: RouteContext<"/o/[id]/bill/pdf">) {
  const { id } = await params;
  const token = new URL(request.url).searchParams.get("k") ?? "";
  const bill = await guestBill(id, token);
  if (!bill) return new Response("This bill isn't here.", { status: 404 });
  const bytes = await billPdf(billPdfInput(bill));
  const name = `bill-${String(bill.order.number).padStart(3, "0")}.pdf`;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex"
    }
  });
}
