import { describe, expect, it } from "vitest";
import type { OrderStatus } from "@/lib/core";
import {
  billPaymentText,
  guestView,
  type PaymentSettings,
  type PaymentStatus,
  paidByText,
  paymentChoices,
  paymentRefusal,
  staffCanMarkPaid,
  staffPaymentText
} from "@/lib/payments";

const settings = (over: Partial<PaymentSettings> = {}): PaymentSettings => ({
  pay_at_counter: true,
  pay_online: true,
  pay_upi: true,
  upi_id: "cafe@okbank",
  pay_at_checkout: true,
  ...over
});

describe("paymentChoices for a room", () => {
  it("has no counter and puts room last", () => {
    expect(paymentChoices(settings(), true)).toEqual(["upi", "online", "room"]);
  });

  it("offers room only when checkout payment is on", () => {
    expect(paymentChoices(settings({ pay_at_checkout: false }), true)).toEqual(["upi", "online"]);
    expect(paymentChoices(settings({ pay_at_checkout: undefined }), true)).toEqual(["upi", "online"]);
  });

  it("never offers room outside a room", () => {
    expect(paymentChoices(settings())).toEqual(["counter", "upi", "online"]);
  });
});

describe("paymentRefusal for a room", () => {
  it("refuses the counter inside a room", () => {
    expect(paymentRefusal("counter", settings(), true)).toBe("Please pay now, or add the order to your room bill.");
  });

  it("refuses room outside a room", () => {
    expect(paymentRefusal("room", settings())).toBe("Only room orders can be paid at checkout.");
  });

  it("refuses room when checkout is off, and allows it when on", () => {
    expect(paymentRefusal("room", settings({ pay_at_checkout: false }), true)).toBe(
      "Paying at checkout is off. Please choose another way to pay."
    );
    expect(paymentRefusal("room", settings(), true)).toBeNull();
  });
});

describe("staffPaymentText for a room", () => {
  it("reads as the room bill while unpaid", () => {
    expect(staffPaymentText({ payment_method: "room", payment_status: "unpaid" })).toEqual({
      text: "Room bill, paid at checkout",
      tone: "plain"
    });
  });

  it("names how a paid room order was settled", () => {
    const text = (paid_via: "cash" | "card" | "upi" | "online" | null) =>
      staffPaymentText({ payment_method: "room", payment_status: "paid", paid_via }).text;
    expect(text("cash")).toBe("Paid at checkout (Cash)");
    expect(text("card")).toBe("Paid at checkout (Card)");
    expect(text("upi")).toBe("Paid at checkout (UPI)");
    expect(text("online")).toBe("Paid at checkout (Online)");
    expect(text(null)).toBe("Paid at checkout");
    expect(staffPaymentText({ payment_method: "room", payment_status: "paid", paid_via: "cash" }).tone).toBe("paid");
  });
});

describe("staffCanMarkPaid for a room", () => {
  it("is never true for a room order", () => {
    const statuses: PaymentStatus[] = ["unpaid", "pending", "paid", "failed", "refunded"];
    const orderStatuses: OrderStatus[] = ["placed", "preparing", "ready", "served", "cancelled"];
    for (const payment_status of statuses)
      for (const status of orderStatuses)
        expect(staffCanMarkPaid({ payment_method: "room", payment_status, status })).toBe(false);
  });
});

describe("guestView for a room order", () => {
  it("shows the room bill while the order is active", () => {
    expect(guestView({ status: "preparing", payment_status: "unpaid", payment_method: "room", room: true })).toEqual({
      stage: "active",
      payment: { kind: "room", text: "Added to your room bill. Pay at checkout." },
      polling: true
    });
  });

  it("is complete once served, without waiting for payment", () => {
    expect(guestView({ status: "served", payment_status: "unpaid", payment_method: "room", room: true })).toMatchObject(
      {
        stage: "complete",
        polling: false
      }
    );
  });

  it("tells a room guest to call the front desk when online payment failed or did not finish", () => {
    const failed = guestView({ status: "placed", payment_status: "failed", payment_method: "online", room: true });
    expect(failed.payment).toEqual({ kind: "counter", text: "Payment failed. Please call the front desk." });
    const pending = guestView({ status: "placed", payment_status: "pending", payment_method: "online", room: true });
    expect(pending.payment).toEqual({ kind: "counter", text: "Payment not finished. Please call the front desk." });
    const outside = guestView({ status: "placed", payment_status: "failed", payment_method: "online" });
    expect(outside.payment).toEqual({ kind: "counter", text: "Payment failed. Please pay at the counter." });
  });

  it("tells a room guest to pay the staff for a counter order", () => {
    expect(
      guestView({ status: "placed", payment_status: "unpaid", payment_method: "counter", room: true }).payment
    ).toEqual({
      kind: "counter",
      text: "Pay the staff when your order arrives"
    });
    expect(guestView({ status: "placed", payment_status: "unpaid", payment_method: "counter" }).payment).toEqual({
      kind: "counter",
      text: "Pay at the counter"
    });
  });

  it("stops polling a cancelled room order", () => {
    expect(
      guestView({ status: "cancelled", payment_status: "unpaid", payment_method: "room", room: true })
    ).toMatchObject({
      stage: "cancelled",
      polling: false
    });
  });
});

describe("billPaymentText and paidByText", () => {
  it("covers room", () => {
    expect(billPaymentText("room", "unpaid")).toBe("On the room bill, to pay at checkout");
    expect(billPaymentText("room", "paid", "card")).toBe("Paid at checkout (Card)");
    expect(billPaymentText("room", "refunded")).toBe("Refunded");
  });

  it("names how a counter order was paid", () => {
    expect(paidByText("counter", "card")).toBe("Paid by card");
    expect(paidByText("counter", "upi")).toBe("Paid by UPI at the counter");
    expect(paidByText("counter", "cash")).toBe("Paid at the counter");
    expect(paidByText("counter")).toBe("Paid at the counter");
  });
});
