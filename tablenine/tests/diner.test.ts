import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  serviceClient: vi.fn()
}));
vi.mock("@/lib/data", () => ({
  checkOrderToken: vi.fn(),
  getMenu: vi.fn(),
  getSettings: vi.fn(),
  getTableByCode: vi.fn()
}));

const { capturedPaymentEffect, capturedPaymentMatches, codeLimitError, tableOrderLimitReached } = await import(
  "@/lib/diner"
);

describe("codeLimitError", () => {
  const paid = { paid: true, dailyLimit: 300 };

  it("allows codes up to each limit, counting the new one", () => {
    expect(codeLimitError({ phone: 3, table: 30 })).toBeNull();
    expect(codeLimitError({ phone: 3, phoneMinute: 1, phoneDay: 6, table: 30, site: 300 }, paid)).toBeNull();
  });

  it("names the limit that was passed", () => {
    expect(codeLimitError({ phone: 4, table: 1 })).toMatch(/this number/);
    expect(codeLimitError({ phone: 1, table: 31 })).toMatch(/this QR code/);
    expect(codeLimitError({ phone: 1, table: 1, site: 301 }, paid)).toMatch(/a lot of codes/);
  });

  it("never lets the site-wide count block guests when no paid message is sent", () => {
    expect(codeLimitError({ phone: 1, table: 1, site: 1_000_000 })).toBeNull();
    expect(codeLimitError({ phone: 1, table: 1, site: 1_000_000 }, { paid: false, dailyLimit: 300 })).toBeNull();
  });

  it("sends one WhatsApp code a minute and six a day to one number", () => {
    expect(codeLimitError({ phone: 2, phoneMinute: 2, phoneDay: 2, table: 1, site: 1 }, paid)).toMatch(/just sent/);
    expect(codeLimitError({ phone: 1, phoneMinute: 1, phoneDay: 7, table: 1, site: 1 }, paid)).toMatch(/today/);
    expect(codeLimitError({ phone: 2, phoneMinute: 2, phoneDay: 7, table: 1 })).toBeNull();
  });

  it("lets a pickup point send more codes than a table", () => {
    expect(codeLimitError({ phone: 1, table: 150 }, { pickup: true })).toBeNull();
    expect(codeLimitError({ phone: 1, table: 151 }, { pickup: true })).toMatch(/this QR code/);
  });

  it("reminds the guest the number is optional, and never promises a one-minute wait for a shared limit", () => {
    for (const [counts, options] of [
      [{ phone: 4, table: 1 }, {}],
      [{ phone: 1, table: 31 }, {}],
      [{ phone: 1, table: 1, site: 301 }, paid],
      [{ phone: 1, phoneDay: 7, table: 1 }, paid]
    ] as const) {
      const message = codeLimitError(counts, options) ?? "";
      expect(message).toMatch(/order without a number/);
      expect(message).not.toMatch(/a minute/);
    }
  });

  it("treats a failed count as over the limit", () => {
    expect(codeLimitError({ phone: Number.POSITIVE_INFINITY, table: 0 })).not.toBeNull();
    expect(codeLimitError({ phone: 1, table: 1, site: Number.POSITIVE_INFINITY }, paid)).not.toBeNull();
  });
});

describe("tableOrderLimitReached", () => {
  it("allows fifteen live orders per table in the window", () => {
    expect(tableOrderLimitReached(14)).toBe(false);
    expect(tableOrderLimitReached(15)).toBe(true);
  });
});

describe("capturedPaymentEffect", () => {
  it("marks paid only from unpaid, pending or failed", () => {
    for (const payment_status of ["unpaid", "pending", "failed"])
      expect(capturedPaymentEffect({ status: "placed", payment_status })).toBe("mark-paid");
    for (const payment_status of ["paid", "refunded"])
      expect(capturedPaymentEffect({ status: "served", payment_status })).toBe("none");
  });

  it("only records the payment on a cancelled order", () => {
    expect(capturedPaymentEffect({ status: "cancelled", payment_status: "pending" })).toBe("record-only");
  });
});

describe("capturedPaymentMatches", () => {
  const order = { total_paise: 52_500 };

  it("needs a capture of exactly the order total", () => {
    expect(capturedPaymentMatches({ status: "captured", amount: 52_500 }, order)).toBe(true);
    expect(capturedPaymentMatches({ status: "captured", amount: 100 }, order)).toBe(false);
    expect(capturedPaymentMatches({ status: "authorized", amount: 52_500 }, order)).toBe(false);
    expect(capturedPaymentMatches({ status: "captured" }, order)).toBe(false);
  });
});
