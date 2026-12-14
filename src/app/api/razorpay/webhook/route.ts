import { applyPaymentEvent, type RazorpayPayment } from "@/lib/diner";
import { verifyWebhookSignature } from "@/lib/razorpay";

type PaymentEvent = { event?: string; payload?: { payment?: { entity?: RazorpayPayment } } };

/**
 * Razorpay webhook (payment.captured, payment.failed). Backs up the browser's confirmation, for diners who close the
 * page before it reports back. Set it up in the Razorpay dashboard with RAZORPAY_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (!(await verifyWebhookSignature(body, request.headers.get("x-razorpay-signature") ?? ""))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let event: PaymentEvent;
  try {
    event = JSON.parse(body) as PaymentEvent;
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  await applyPaymentEvent(event.event, event.payload?.payment?.entity);
  return new Response("OK", { status: 200 });
}
