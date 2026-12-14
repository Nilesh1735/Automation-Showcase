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
  it("allows codes up to each limit, counting the new one", () => {
    expect(codeLimitError({ phone: 3, table: 20, site: 200 })).toBeNull();
  });

  it("names the limit that was passed", () => {
    expect(codeLimitError({ phone: 4, table: 1, site: 1 })).toMatch(/this number/);
    expect(codeLimitError({ phone: 1, table: 21, site: 1 })).toMatch(/this table/);
    expect(codeLimitError({ phone: 1, table: 1, site: 201 })).toMatch(/a lot of codes/);
  });

  it("treats a failed count as over the limit", () => {
    expect(codeLimitError({ phone: Number.POSITIVE_INFINITY, table: 0, site: 0 })).not.toBeNull();
  });
});

describe("tableOrderLimitReached", () => {
  it("allows eight orders per table in the window", () => {
    expect(tableOrderLimitReached(7)).toBe(false);
    expect(tableOrderLimitReached(8)).toBe(true);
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
