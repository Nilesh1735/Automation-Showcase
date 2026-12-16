import { describe, expect, it } from "vitest";
import { hasAWayToPay, parseUpiSettings } from "@/lib/payment-settings";
import {
  billDateTime,
  billLines,
  billPaymentText,
  billSummaryText,
  billTemplateValues,
  gstSplit,
  guestView,
  isGstin,
  isUpiId,
  normalPollMs,
  paymentChoices,
  paymentRefusal,
  pollInterval,
  shortName,
  staffCanMarkPaid,
  staffPaymentText,
  upiAmount,
  upiPayLink,
  upiPollMs,
  whatsAppShareLink
} from "@/lib/payments";

describe("upiAmount", () => {
  it("writes rupees with two decimals", () => {
    expect(upiAmount(12345)).toBe("123.45");
    expect(upiAmount(100)).toBe("1.00");
    expect(upiAmount(5)).toBe("0.05");
    expect(upiAmount(1999)).toBe("19.99");
    expect(upiAmount(1000000)).toBe("10000.00");
  });
});

describe("upiPayLink", () => {
  it("builds a upi://pay link with values URL-encoded and a literal @", () => {
    const link = upiPayLink({
      upiId: "cafe.owner@okbank",
      payeeName: "Chai & Co",
      amountPaise: 45050,
      restaurantName: "Chai & Co",
      orderNumber: 12
    });
    expect(link).toBe(
      "upi://pay?pa=cafe.owner@okbank&pn=Chai%20%26%20Co&am=450.50&cu=INR&tn=Chai%20%26%20Co%20order%2012"
    );
  });

  it("reads back to the same values", () => {
    const link = upiPayLink({
      upiId: "a.b@upi",
      payeeName: "Rāma's Kitchen #1",
      amountPaise: 100,
      restaurantName: "Rāma's Kitchen",
      orderNumber: 7
    });
    const params = new URLSearchParams(link.slice("upi://pay?".length));
    expect(params.get("pa")).toBe("a.b@upi");
    expect(params.get("pn")).toBe("Rāma's Kitchen #1");
    expect(params.get("am")).toBe("1.00");
    expect(params.get("cu")).toBe("INR");
    expect(params.get("tn")).toBe("Rāma's Kitchen order 7");
  });

  it("shortens a long restaurant name in the note at a word", () => {
    expect(shortName("The Grand Old Southern Coffee House")).toBe("The Grand Old");
    expect(shortName("  Blue   Tokai  ")).toBe("Blue Tokai");
  });
});

describe("UPI ID and GSTIN checks", () => {
  it("accepts name@bank UPI IDs and refuses others", () => {
    expect(isUpiId("cafe.owner@okhdfcbank")).toBe(true);
    expect(isUpiId("9876543210@ybl")).toBe(true);
    expect(isUpiId("no-at-sign")).toBe(false);
    expect(isUpiId("a@b")).toBe(false);
    expect(isUpiId("name@bank@x")).toBe(false);
    expect(isUpiId("na me@bank")).toBe(false);
  });

  it("accepts a well-formed GSTIN", () => {
    expect(isGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isGstin("27aapfu0939f1zv")).toBe(false);
    expect(isGstin("27AAPFU0939F1Z")).toBe(false);
  });
});

const settings = { pay_at_counter: true, pay_online: false, pay_upi: true, upi_id: "cafe@okbank" };

describe("payment method validation", () => {
  it("offers the counter, then UPI, then online", () => {
    expect(paymentChoices({ ...settings, pay_online: true })).toEqual(["counter", "upi", "online"]);
    expect(paymentChoices({ ...settings, pay_at_counter: false })).toEqual(["upi"]);
  });

  it("accepts UPI only when it is on and a UPI ID is set", () => {
    expect(paymentRefusal("upi", settings)).toBeNull();
    expect(paymentRefusal("upi", { ...settings, pay_upi: false })).toMatch(/UPI payment is off/);
    expect(paymentRefusal("upi", { ...settings, upi_id: null })).toMatch(/UPI payment is off/);
    expect(paymentRefusal("upi", { ...settings, upi_id: "broken" })).toMatch(/UPI payment is off/);
    expect(paymentChoices({ ...settings, upi_id: null })).toEqual(["counter"]);
  });

  it("refuses the counter and online when they are off", () => {
    expect(paymentRefusal("counter", { ...settings, pay_at_counter: false })).toMatch(/counter is off/);
    expect(paymentRefusal("online", settings)).toMatch(/Online payment is off/);
    expect(paymentRefusal("counter", settings)).toBeNull();
  });
});

describe("parseUpiSettings", () => {
  it("saves a UPI ID, payee name and an upper-cased GSTIN", () => {
    expect(
      parseUpiSettings({ pay_upi: true, upi_id: " cafe@okbank ", upi_name: "Cafe", gstin: "27aapfu0939f1zv" })
    ).toEqual({
      ok: true,
      value: { pay_upi: true, upi_id: "cafe@okbank", upi_name: "Cafe", gstin: "27AAPFU0939F1ZV" }
    });
  });

  it("keeps empty fields empty", () => {
    expect(parseUpiSettings({ pay_upi: false, upi_id: "", upi_name: "", gstin: "" })).toEqual({
      ok: true,
      value: { pay_upi: false, upi_id: null, upi_name: "", gstin: null }
    });
  });

  it("needs a UPI ID to switch UPI on, and checks its shape and the GSTIN's", () => {
    expect(parseUpiSettings({ pay_upi: true, upi_id: "", upi_name: "", gstin: "" })).toEqual({
      ok: false,
      error: "Add your UPI ID to let guests pay by UPI."
    });
    expect(parseUpiSettings({ pay_upi: false, upi_id: "nope", upi_name: "", gstin: "" }).ok).toBe(false);
    expect(parseUpiSettings({ pay_upi: false, upi_id: "", upi_name: "", gstin: "12345" }).ok).toBe(false);
    expect(parseUpiSettings({ pay_upi: false, upi_id: "", upi_name: "x".repeat(61), gstin: "" }).ok).toBe(false);
  });

  it("counts UPI as a way to pay", () => {
    expect(hasAWayToPay({ pay_at_counter: false, pay_online: false, pay_upi: true })).toBe(true);
    expect(hasAWayToPay({ pay_at_counter: false, pay_online: false, pay_upi: false })).toBe(false);
  });
});

describe("guestView", () => {
  it("asks for payment at the counter while unpaid", () => {
    const view = guestView({ status: "preparing", payment_status: "unpaid", payment_method: "counter" });
    expect(view).toEqual({ stage: "active", payment: { kind: "counter", text: "Pay at the counter" }, polling: true });
  });

  it("shows the UPI panel, then waits for staff after the guest says paid", () => {
    expect(guestView({ status: "placed", payment_status: "unpaid", payment_method: "upi" }).payment.kind).toBe(
      "upi-due"
    );
    const waiting = guestView({ status: "placed", payment_status: "pending", payment_method: "upi" });
    expect(waiting.payment.kind).toBe("upi-waiting");
    expect(waiting.polling).toBe(true);
  });

  it("shows paid with the method, and keeps following the kitchen", () => {
    expect(guestView({ status: "ready", payment_status: "paid", payment_method: "counter" })).toEqual({
      stage: "active",
      payment: { kind: "paid", text: "Paid at the counter" },
      polling: true
    });
    expect(guestView({ status: "placed", payment_status: "paid", payment_method: "upi" }).payment).toEqual({
      kind: "paid",
      text: "Paid by UPI"
    });
    expect(guestView({ status: "placed", payment_status: "paid", payment_method: "online" }).payment).toEqual({
      kind: "paid",
      text: "Paid online"
    });
  });

  it("is complete and stops polling once paid and served", () => {
    expect(guestView({ status: "served", payment_status: "paid", payment_method: "upi" })).toEqual({
      stage: "complete",
      payment: { kind: "paid", text: "Paid by UPI" },
      polling: false
    });
  });

  it("is complete once paid and collected at a pickup point (collected is the served status)", () => {
    const view = guestView({ status: "served", payment_status: "paid", payment_method: "counter" });
    expect(view.stage).toBe("complete");
    expect(view.polling).toBe(false);
  });

  it("keeps polling a served order that isn't paid yet, so staff marking it paid shows up", () => {
    const view = guestView({ status: "served", payment_status: "unpaid", payment_method: "counter" });
    expect(view.stage).toBe("active");
    expect(view.polling).toBe(true);
  });

  it("stops polling a cancelled order", () => {
    expect(guestView({ status: "cancelled", payment_status: "unpaid", payment_method: "counter" })).toMatchObject({
      stage: "cancelled",
      polling: false
    });
  });
});

describe("pollInterval", () => {
  const waiting = guestView({ status: "placed", payment_status: "pending", payment_method: "upi" });
  const due = guestView({ status: "placed", payment_status: "unpaid", payment_method: "upi" });
  const done = guestView({ status: "served", payment_status: "paid", payment_method: "upi" });

  it("polls every 4 seconds while a UPI payment waits, for 15 minutes", () => {
    expect(pollInterval(waiting, 0, 60_000)).toBe(upiPollMs);
    expect(upiPollMs).toBeGreaterThanOrEqual(4000);
    expect(pollInterval(waiting, 0, 15 * 60_000 + 1)).toBe(normalPollMs);
  });

  it("polls at the normal pace otherwise, and not at all when complete", () => {
    expect(pollInterval(due, null, 0)).toBe(normalPollMs);
    expect(pollInterval(done, 0, 1000)).toBeNull();
  });
});

describe("staff payment text", () => {
  it("names how a paid order was paid", () => {
    expect(staffPaymentText({ payment_method: "counter", payment_status: "paid" }).text).toBe("Paid at the counter");
    expect(staffPaymentText({ payment_method: "upi", payment_status: "paid" }).text).toBe("Paid by UPI");
    expect(staffPaymentText({ payment_method: "online", payment_status: "paid" }).text).toBe("Paid online");
  });

  it("tells staff when a UPI guest says they paid", () => {
    expect(staffPaymentText({ payment_method: "upi", payment_status: "unpaid" }).text).toBe("UPI, not paid yet");
    expect(staffPaymentText({ payment_method: "upi", payment_status: "pending" })).toEqual({
      text: "Guest says paid. Check your UPI app",
      tone: "alert"
    });
  });

  it("lets staff mark counter and UPI orders paid, not Razorpay or cancelled ones", () => {
    expect(staffCanMarkPaid({ payment_method: "counter", payment_status: "unpaid", status: "served" })).toBe(true);
    expect(staffCanMarkPaid({ payment_method: "upi", payment_status: "pending", status: "placed" })).toBe(true);
    expect(staffCanMarkPaid({ payment_method: "upi", payment_status: "paid", status: "placed" })).toBe(false);
    expect(staffCanMarkPaid({ payment_method: "online", payment_status: "pending", status: "placed" })).toBe(false);
    expect(staffCanMarkPaid({ payment_method: "counter", payment_status: "unpaid", status: "cancelled" })).toBe(false);
  });
});

describe("billLines", () => {
  const order = {
    order_items: [
      { id: "1", name: "Masala dosa", choices: "", quantity: 2, unit_price_paise: 12000 },
      { id: "2", name: "Cold coffee", choices: "Large, Oat milk", quantity: 1, unit_price_paise: 18050 }
    ],
    subtotal_paise: 42050,
    discount_paise: 4205,
    tax_paise: 1892,
    total_paise: 39737
  };

  it("works out each line and keeps the order's saved totals", () => {
    const bill = billLines(order);
    expect(bill.lines.map((line) => line.amount)).toEqual([24000, 18050]);
    expect(bill.lines[1]).toMatchObject({ unit: 18050, quantity: 1, choices: "Large, Oat milk" });
    expect(bill).toMatchObject({ subtotal: 42050, discount: 4205, tax: 1892, total: 39737, matches: true });
  });

  it("notices totals that don't add up", () => {
    expect(billLines({ ...order, total_paise: 1 }).matches).toBe(false);
  });

  it("states the payment and the time in India", () => {
    expect(billPaymentText("upi", "paid")).toBe("Paid by UPI");
    expect(billPaymentText("upi", "pending")).toBe("UPI, waiting for the staff to confirm");
    expect(billPaymentText("counter", "unpaid")).toBe("To pay at the counter");
    expect(billDateTime("2026-12-16T08:05:00Z")).toMatch(/16 Dec 2026.*1:35/);
  });
});

describe("WhatsApp bill text", () => {
  const billUrl = "https://example.test/o/abc/bill?k=0123";

  it("sums up the bill with its link", () => {
    expect(
      billSummaryText({ restaurantName: "Chai & Co", orderNumber: 7, totalPaise: 45050, paid: "upi", billUrl })
    ).toBe(`Your bill from Chai & Co\nOrder #007, total ₹450.50. Paid by UPI.\nView the bill: ${billUrl}`);
    expect(
      billSummaryText({ restaurantName: "Chai & Co", orderNumber: 7, totalPaise: 45000, paid: null, billUrl })
    ).toContain("total ₹450.");
  });

  it("makes wa.me links, with or without a number", () => {
    expect(whatsAppShareLink("Hi & bye", "+919000000001")).toBe("https://wa.me/919000000001?text=Hi%20%26%20bye");
    expect(whatsAppShareLink("Hi")).toBe("https://wa.me/?text=Hi");
  });

  it("fills the bill template's four body values in order", () => {
    expect(billTemplateValues({ restaurantName: "Chai & Co", orderNumber: 12, totalPaise: 45050, billUrl })).toEqual([
      "Chai & Co",
      "#012",
      "₹450.50",
      billUrl
    ]);
  });
});

describe("gstSplit", () => {
  it("splits GST into equal CGST and SGST that add up to the tax", () => {
    expect(gstSplit(1450, "5.00", "GST")).toEqual({ rate: "2.5%", cgst: 725, sgst: 725 });
    expect(gstSplit(795, 5, "gst")).toEqual({ rate: "2.5%", cgst: 398, sgst: 397 });
    expect(gstSplit(1800, 18, "GST")).toEqual({ rate: "9%", cgst: 900, sgst: 900 });
  });

  it("keeps one line for other taxes or no tax", () => {
    expect(gstSplit(500, 5, "VAT")).toBeNull();
    expect(gstSplit(0, 5, "GST")).toBeNull();
  });
});
