import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

const keySecret = "test_key_secret";
const webhookSecret = "test_webhook_secret";
const sign = (secret: string, message: string) => createHmac("sha256", secret).update(message).digest("hex");

let verifyCheckoutSignature: typeof import("@/lib/razorpay").verifyCheckoutSignature;
let verifyWebhookSignature: typeof import("@/lib/razorpay").verifyWebhookSignature;

beforeAll(async () => {
  process.env.RAZORPAY_KEY_ID = "rzp_test_id";
  process.env.RAZORPAY_KEY_SECRET = keySecret;
  process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
  ({ verifyCheckoutSignature, verifyWebhookSignature } = await import("@/lib/razorpay"));
});

describe("verifyCheckoutSignature", () => {
  const signature = sign(keySecret, "order_1|pay_1");
  it("accepts a correct signature", async () => {
    expect(await verifyCheckoutSignature("order_1", "pay_1", signature)).toBe(true);
  });
  it("rejects a wrong order, payment, signature or empty input", async () => {
    expect(await verifyCheckoutSignature("order_2", "pay_1", signature)).toBe(false);
    expect(await verifyCheckoutSignature("order_1", "pay_2", signature)).toBe(false);
    expect(await verifyCheckoutSignature("order_1", "pay_1", `${signature.slice(0, -1)}0`)).toBe(false);
    expect(await verifyCheckoutSignature("order_1", "", signature)).toBe(false);
    expect(await verifyCheckoutSignature("order_1", "pay_1", "")).toBe(false);
  });
  it("rejects a signature made with the webhook secret", async () => {
    expect(await verifyCheckoutSignature("order_1", "pay_1", sign(webhookSecret, "order_1|pay_1"))).toBe(false);
  });
});

describe("verifyWebhookSignature", () => {
  const body = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_1" } } }
  });
  it("accepts a correct signature over the raw body", async () => {
    expect(await verifyWebhookSignature(body, sign(webhookSecret, body))).toBe(true);
  });
  it("rejects a changed body, wrong secret or missing signature", async () => {
    expect(await verifyWebhookSignature(`${body} `, sign(webhookSecret, body))).toBe(false);
    expect(await verifyWebhookSignature(body, sign("other", body))).toBe(false);
    expect(await verifyWebhookSignature(body, "")).toBe(false);
  });
  it("rejects everything when no webhook secret is set", async () => {
    const saved = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = "";
    try {
      expect(await verifyWebhookSignature(body, sign("", body))).toBe(false);
    } finally {
      process.env.RAZORPAY_WEBHOOK_SECRET = saved;
    }
  });
});
