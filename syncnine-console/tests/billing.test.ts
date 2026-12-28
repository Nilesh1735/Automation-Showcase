import { describe, expect, it } from "vitest";
import {
  dateLabel,
  discountNote,
  invoiceNumber,
  isGstin,
  isUpiId,
  isUtr,
  normalizePhone,
  offerPrice,
  parseRupees,
  paymentMessage,
  payUrl,
  rupees,
  shortName,
  statusTone,
  upiAmount,
  upiPayLink,
  whatsappLink,
  workspaceMessage
} from "@/lib/billing";

describe("money", () => {
  it("formats rupees the Indian way, dropping zero paise", () => {
    expect(rupees(99900)).toBe("₹999");
    expect(rupees(12345678)).toBe("₹1,23,456.78");
    expect(rupees(100050)).toBe("₹1,000.50");
  });

  it("reads typed prices into paise", () => {
    expect(parseRupees("999")).toBe(99900);
    expect(parseRupees("₹ 1,000.5")).toBe(100050);
    expect(parseRupees("9999.99")).toBe(999999);
    expect(parseRupees("1.234")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
    expect(parseRupees("abc")).toBeNull();
    expect(parseRupees("")).toBeNull();
  });

  it("writes UPI amounts with integer maths", () => {
    expect(upiAmount(99900)).toBe("999.00");
    expect(upiAmount(5)).toBe("0.05");
    expect(upiAmount(-10)).toBe("0.00");
  });
});

describe("offer", () => {
  it("takes the percent off and rounds down to a whole rupee", () => {
    expect(offerPrice(349900, 20)).toBe(279900);
    expect(offerPrice(349900, 0)).toBe(349900);
    expect(offerPrice(100000, 20)).toBe(80000);
    expect(offerPrice(99950, 10)).toBe(89900);
    expect(offerPrice(100, 90)).toBe(100);
  });

  it("says what the discount is, and nothing at full price", () => {
    expect(discountNote(349900, 20)).toBe("20% off ₹3,499");
    expect(discountNote(349900, 0)).toBe("");
  });
});

describe("UPI link", () => {
  it("keeps @ literal and encodes the rest, with a short note naming the client and number", () => {
    const link = upiPayLink({
      upiId: "name@okaxis",
      payeeName: "AgentNine Studio",
      amountPaise: 99900,
      clientName: "Sharma Dental Clinic Andheri West",
      number: 7
    });
    expect(link).toBe(
      "upi://pay?pa=name@okaxis&pn=AgentNine%20Studio&am=999.00&cu=INR&tn=SyncNine%20Sharma%20Dental%20SN-0007"
    );
  });

  it("shortens names at a word break", () => {
    expect(shortName("Sharma Dental Clinic Andheri", 16)).toBe("Sharma Dental");
    expect(shortName("  Cafe   Nine  ")).toBe("Cafe Nine");
    expect(shortName("Supercalifragilisticexpialidocious", 10)).toBe("Supercalif");
  });

  it("numbers invoices SN-0001", () => {
    expect(invoiceNumber(1)).toBe("SN-0001");
    expect(invoiceNumber(12345)).toBe("SN-12345");
  });
});

describe("checks", () => {
  it("accepts only 12-digit UPI references", () => {
    expect(isUtr("123456789012")).toBe(true);
    expect(isUtr("12345678901")).toBe(false);
    expect(isUtr("12345678901a")).toBe(false);
  });

  it("checks UPI IDs and GSTINs like the database does", () => {
    expect(isUpiId("name@okaxis")).toBe(true);
    expect(isUpiId("shop.name-1@ybl")).toBe(true);
    expect(isUpiId("no-at-sign")).toBe(false);
    expect(isUpiId("a@1bank")).toBe(false);
    expect(isGstin("22AAAAA0000A1Z5")).toBe(true);
    expect(isGstin("22AAAAA0000A1Z")).toBe(false);
  });

  it("cleans WhatsApp numbers to digits with country code", () => {
    expect(normalizePhone("+91 98765 43210")).toBe("919876543210");
    expect(normalizePhone("0091-98765-43210")).toBe("919876543210");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("098765 43210")).toBeNull();
  });
});

describe("status", () => {
  it("knows which need attention", () => {
    expect(statusTone("active")).toBe("ink");
    expect(statusTone("overdue")).toBe("red");
    expect(statusTone("cancelled")).toBe("plain");
  });
});

describe("sharing", () => {
  it("labels business dates without shifting the day", () => {
    expect(dateLabel("2026-12-18")).toBe("18 Dec 2026");
    expect(dateLabel("2027-01-01T00:00:00")).toBe("1 Jan 2027");
    expect(dateLabel(null)).toBe("");
  });

  it("builds the pay link and the WhatsApp message", () => {
    const id = "0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f";
    const link = payUrl("https://console.example.com", id, "a".repeat(64));
    expect(link).toBe(`https://console.example.com/pay/${id}?k=${"a".repeat(64)}`);
    const text = paymentMessage({
      clientName: "Asha",
      planName: "Basic",
      amountPaise: 99900,
      periodStart: "2027-01-01",
      periodEnd: "2027-01-31",
      link
    });
    expect(text).toContain("1 Jan 2027 to 31 Jan 2027 is ₹999.");
    expect(text).toContain(link);
    const offer = paymentMessage({
      clientName: "Asha",
      planName: "Basic",
      amountPaise: 279900,
      discount: discountNote(349900, 20),
      periodStart: "2027-01-01",
      periodEnd: "2027-01-31",
      link
    });
    expect(offer).toContain("1 Jan 2027 to 31 Jan 2027 is ₹2,799 (20% off ₹3,499).");
    expect(whatsappLink("919876543210", "Hi & bye")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye");
    expect(whatsappLink("", "Hi")).toBe("https://wa.me/?text=Hi");
    expect(workspaceMessage("Asha", "https://x.test/password?key=1")).toBe(
      "Hi Asha,\nYour SyncNine is ready. Choose your password here:\nhttps://x.test/password?key=1\nThe link works once, for two days."
    );
  });
});
