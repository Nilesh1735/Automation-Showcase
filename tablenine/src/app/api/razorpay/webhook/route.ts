import { applyPaymentEvent, type RazorpayPayment } from "@/lib/diner";
import { readCappedText } from "@/lib/body";
import { verifyWebhookSignature } from "@/lib/razorpay";

/** Razorpay's payment events are a few KB; anything far larger is refused before it is read or hashed. */
const maxWebhookBytes = 64 * 1024;

type PaymentEvent = { event?: string; payload?: { payment?: { entity?: RazorpayPayment } } };

/**
 * Razorpay webhook (payment.captured, payment.failed). Backs up the browser's confirmation, for diners who close the
 * page before it reports back. Set it up in the Razorpay dashboard with RAZORPAY_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  if (!signature || signature.length > 256) return new Response("Invalid signature", { status: 401 });
  const body = await readCappedText(request, maxWebhookBytes);
  if (body === null) return new Response("Too large", { status: 413 });
  if (!(await verifyWebhookSignature(body, signature))) {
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
