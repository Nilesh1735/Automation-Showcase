import { getOrderStatusForDiner } from "@/lib/data";

/** The diner's status page polls this with the token from its own link. */
export async function GET(request: Request, { params }: RouteContext<"/api/orders/[id]">) {
  const { id } = await params;
  const token = new URL(request.url).searchParams.get("k") ?? "";
  const order = await getOrderStatusForDiner(id, token);
  if (!order) return Response.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(
    {
      status: order.status,
      payment_status: order.payment_status,
      payment_method: order.payment_method,
      paid_via: order.paid_via,
      room: order.room,
      pickup: order.pickup
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
