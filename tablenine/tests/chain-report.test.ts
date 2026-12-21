import { describe, expect, it } from "vitest";
import {
  chainPeriodFrom,
  chainSecretFrom,
  chainTotals,
  type OutletSummary,
  outletSummarySchema,
  parseChainOutlets
} from "@/lib/chain-report";

const summary = (outlet: string, overrides: Partial<OutletSummary> = {}): OutletSummary => ({
  name: "Cafe",
  outlet,
  open: true,
  days: 1,
  from: "2026-12-21",
  to: "2026-12-21",
  bills: { count: 2, voided: 0, total: 100_000 },
  paidVia: { cash: { count: 1, total: 40_000 }, upi: { count: 1, total: 60_000 } },
  orders: { count: 3, cancelled: 1 },
  kitchen: { placed: 1, preparing: 0, ready: 0 },
  unpaid: { count: 1, total: 20_000 },
  topDishes: [
    { name: "Masala Chai", quantity: 4 },
    { name: "Paneer Tikka", quantity: 2 }
  ],
  lowStock: [],
  lowStockCount: 0,
  rating: { count: 2, average: 4.5 },
  ...overrides
});

describe("chainPeriodFrom", () => {
  it("allows today, 7 and 30 days, and falls back to today", () => {
    expect(chainPeriodFrom("7")).toBe(7);
    expect(chainPeriodFrom("30")).toBe(30);
    expect(chainPeriodFrom(undefined)).toBe(1);
    expect(chainPeriodFrom("365")).toBe(1);
    expect(chainPeriodFrom(["7"])).toBe(7);
  });
});

describe("chainSecretFrom", () => {
  it("needs at least 32 characters", () => {
    expect(chainSecretFrom(undefined)).toBeNull();
    expect(chainSecretFrom("short")).toBeNull();
    expect(chainSecretFrom("a".repeat(32))).toBe("a".repeat(32));
  });
});

describe("parseChainOutlets", () => {
  it("keeps valid https outlets, as origins, once each", () => {
    const outlets = parseChainOutlets(
      JSON.stringify([
        { name: " Indiranagar ", url: "https://indiranagar.example.com/admin" },
        { name: "Again", url: "https://indiranagar.example.com" },
        { name: "Koramangala", url: "https://kora.example.com" }
      ])
    );
    expect(outlets).toEqual([
      { name: "Indiranagar", url: "https://indiranagar.example.com" },
      { name: "Koramangala", url: "https://kora.example.com" }
    ]);
  });

  it("refuses plain http except on this computer, and bad entries", () => {
    const outlets = parseChainOutlets(
      JSON.stringify([
        { name: "Plain", url: "http://cafe.example.com" },
        { name: "Local", url: "http://desk.localhost:3011" },
        { name: "", url: "https://noname.example.com" },
        { name: "Login", url: "https://user:pass@cafe.example.com" },
        { name: "Script", url: "javascript:alert(1)" },
        "nonsense"
      ])
    );
    expect(outlets).toEqual([{ name: "Local", url: "http://desk.localhost:3011" }]);
  });

  it("is empty for missing or broken settings", () => {
    expect(parseChainOutlets(undefined)).toEqual([]);
    expect(parseChainOutlets("not json")).toEqual([]);
    expect(parseChainOutlets('{"name":"x"}')).toEqual([]);
  });
});

describe("outletSummarySchema", () => {
  it("accepts a summary and refuses one with a wrong shape", () => {
    expect(outletSummarySchema.safeParse(summary("A")).success).toBe(true);
    expect(outletSummarySchema.safeParse({ ...summary("A"), bills: { count: -1, voided: 0, total: 0 } }).success).toBe(
      false
    );
    expect(outletSummarySchema.safeParse({ ...summary("A"), days: 365 }).success).toBe(false);
  });
});

describe("chainTotals", () => {
  it("adds up outlets, the payment split and best sellers", () => {
    const totals = chainTotals([
      summary("A"),
      summary("B", {
        bills: { count: 1, voided: 0, total: 50_000 },
        paidVia: { card: { count: 1, total: 50_000 } },
        topDishes: [{ name: "Paneer Tikka", quantity: 5 }],
        rating: { count: 1, average: 3 }
      })
    ]);
    expect(totals.outlets).toBe(2);
    expect(totals.takings).toBe(150_000);
    expect(totals.bills).toBe(3);
    expect(totals.averageBill).toBe(50_000);
    expect(totals.orders).toBe(6);
    expect(totals.unpaid).toBe(40_000);
    expect(totals.byPaidVia.cash).toEqual({ count: 1, total: 40_000 });
    expect(totals.byPaidVia.card).toEqual({ count: 1, total: 50_000 });
    expect(totals.byPaidVia.online).toEqual({ count: 0, total: 0 });
    expect(totals.topDishes[0]).toEqual({ name: "Paneer Tikka", quantity: 7 });
    expect(totals.rating).toEqual({ count: 3, average: 4 });
  });

  it("handles no outlets and no ratings", () => {
    const totals = chainTotals([]);
    expect(totals.averageBill).toBe(0);
    expect(totals.rating.average).toBeNull();
    expect(chainTotals([summary("A", { rating: { count: 0, average: null } })]).rating.average).toBeNull();
  });
});
