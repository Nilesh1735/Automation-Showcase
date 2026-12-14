import "server-only";
import { hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { razorpayKeys, razorpayWebhookSecret } from "@/lib/env";

/** Creates a Razorpay order for an amount in paise (Orders API). Returns null when Razorpay isn't set up. */
export async function createRazorpayOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
  const keys = razorpayKeys();
  if (!keys) return null;
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${keys.keyId}:${keys.keySecret}`)}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes })
  });
  if (!response.ok) throw new Error(`Razorpay refused the order (${response.status})`);
  const order = (await response.json()) as { id: string; amount: number; currency: string };
  return { id: order.id, amount: order.amount, currency: order.currency, keyId: keys.keyId };
}

/** Checks Checkout's signature: HMAC-SHA256 of "<our order id>|<payment id>" with the key secret. */
export async function verifyCheckoutSignature(razorpayOrderId: string, paymentId: string, signature: string) {
  const keys = razorpayKeys();
  if (!keys || !paymentId || !signature) return false;
  const expected = await hmacSha256Hex(keys.keySecret, `${razorpayOrderId}|${paymentId}`);
  return safeEqual(expected, signature);
}

/** Checks a webhook: HMAC-SHA256 of the raw body with the webhook secret. */
export async function verifyWebhookSignature(rawBody: string, signature: string) {
  const secret = razorpayWebhookSecret();
  if (!secret || !signature) return false;
  return safeEqual(await hmacSha256Hex(secret, rawBody), signature);
}
