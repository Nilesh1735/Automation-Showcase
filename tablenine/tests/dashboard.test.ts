import { describe, expect, it } from "vitest";
import { kitchenCounts, lastIndiaDays, salesByDay, topDishes } from "@/lib/dashboard";

describe("dashboard sums", () => {
  it("lists the last days oldest first, across a month end", () => {
    expect(lastIndiaDays("2026-03-02", 3)).toEqual(["2026-02-28", "2026-03-01", "2026-03-02"]);
    expect(lastIndiaDays("2026-12-19", 1)).toEqual(["2026-12-19"]);
  });

  it("adds bills to their India day and leaves out voided ones and other days", () => {
    const days = ["2026-12-18", "2026-12-19"];
    const week = salesByDay(
      [
        { created_at: "2026-12-18T19:00:00Z", total_paise: 1000, voided_at: null },
        { created_at: "2026-12-18T17:00:00Z", total_paise: 500, voided_at: null },
        { created_at: "2026-12-19T05:00:00Z", total_paise: 700, voided_at: "2026-12-19T06:00:00Z" },
        { created_at: "2026-12-10T05:00:00Z", total_paise: 900, voided_at: null }
      ],
      days
    );
    expect(week).toEqual([
      { day: "2026-12-18", total: 500, count: 1 },
      { day: "2026-12-19", total: 1000, count: 1 }
    ]);
  });

  it("ranks dishes by quantity and skips cancelled orders", () => {
    const orders = [
      {
        status: "served",
        order_items: [
          { name: "Naan", quantity: 2 },
          { name: "Dal", quantity: 1 }
        ]
      },
      { status: "placed", order_items: [{ name: "Dal", quantity: 2 }] },
      { status: "cancelled", order_items: [{ name: "Lassi", quantity: 9 }] },
      { status: "ready", order_items: null }
    ];
    expect(topDishes(orders)).toEqual([
      { name: "Dal", quantity: 3 },
      { name: "Naan", quantity: 2 }
    ]);
    expect(topDishes(orders, 1)).toEqual([{ name: "Dal", quantity: 3 }]);
  });

  it("counts orders and what waits at each kitchen stage", () => {
    expect(
      kitchenCounts([
        { status: "placed" },
        { status: "placed" },
        { status: "preparing" },
        { status: "ready" },
        { status: "served" },
        { status: "cancelled" }
      ])
    ).toEqual({ orders: 5, placed: 2, preparing: 1, ready: 1 });
  });
});
