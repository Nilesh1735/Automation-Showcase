import { describe, expect, it } from "vitest";
import { kotStates, ordersToAutoPrint, readKotPrinter } from "../src/lib/kot";
import { ordersOpen, pauseNotice } from "../src/lib/pause";
import { isReceiptPaper, receiptPageCss, receiptPaperFrom } from "../src/lib/receipt-print";

describe("readKotPrinter", () => {
  it("reads a saved setting", () => {
    expect(readKotPrinter(JSON.stringify({ auto: true, paper: "58" }))).toEqual({ auto: true, paper: "58" });
  });

  it("never prints by itself on anything unreadable", () => {
    expect(readKotPrinter(null)).toEqual({ auto: false, paper: "80" });
    expect(readKotPrinter("{not json")).toEqual({ auto: false, paper: "80" });
    expect(readKotPrinter(JSON.stringify({ auto: "yes", paper: "a4" }))).toEqual({ auto: false, paper: "80" });
  });

  it("always prints by itself on the kitchen's screens, keeping the paper", () => {
    expect(readKotPrinter(null, true)).toEqual({ auto: true, paper: "80" });
    expect(readKotPrinter(JSON.stringify({ auto: false, paper: "58" }), true)).toEqual({ auto: true, paper: "58" });
  });
});

describe("kotStates", () => {
  it("counts copies and keeps the latest time", () => {
    const states = kotStates([
      { order_id: "a", auto: true, printed_at: "2026-12-20T05:00:00Z" },
      { order_id: "a", auto: false, printed_at: "2026-12-20T05:09:00Z" },
      { order_id: "b", auto: false, printed_at: "2026-12-20T05:03:00Z" }
    ]);
    expect(states.get("a")).toEqual({ copies: 2, lastAt: "2026-12-20T05:09:00Z" });
    expect(states.get("b")).toEqual({ copies: 1, lastAt: "2026-12-20T05:03:00Z" });
  });
});

describe("ordersToAutoPrint", () => {
  const orders = [
    { id: "new-2", status: "placed" },
    { id: "cooking", status: "preparing" },
    { id: "printed", status: "placed" },
    { id: "asked", status: "placed" },
    { id: "gone", status: "cancelled" },
    { id: "new-1", status: "placed" }
  ];

  it("prints new orders with no ticket, oldest first, and only once per device", () => {
    const printed = new Map([["printed", { copies: 1, lastAt: "" }]]);
    expect(ordersToAutoPrint(orders, printed, new Set(["asked"])).map((order) => order.id)).toEqual(["new-1", "new-2"]);
  });
});

describe("pause", () => {
  const settings = { accepting_orders: false, accepting_room_orders: true };

  it("lets rooms order while the restaurant is paused, and the other way round", () => {
    expect(ordersOpen(settings, false)).toBe(false);
    expect(ordersOpen(settings, true)).toBe(true);
    expect(ordersOpen({ accepting_orders: true, accepting_room_orders: false }, true)).toBe(false);
  });

  it("says what is paused", () => {
    expect(pauseNotice({ restaurant: true, rooms: true }, true, true)).toBe("");
    expect(pauseNotice({ restaurant: false, rooms: true }, true, true)).toContain("Room orders still come in");
    expect(pauseNotice({ restaurant: true, rooms: false }, true, false)).toBe(
      "Room orders are paused. Restaurant orders still come in. Ask a manager to resume them."
    );
    expect(pauseNotice({ restaurant: false, rooms: false }, true, true)).toContain("Restaurant and room orders");
  });

  it("ignores the room switch where there are no rooms", () => {
    expect(pauseNotice({ restaurant: true, rooms: false }, false, true)).toBe("");
    expect(pauseNotice({ restaurant: false, rooms: true }, false, true)).toContain("New orders are paused");
  });
});

describe("receiptPageCss", () => {
  it("makes the page as wide as the roll and as long as the receipt, with paper for the cutter", () => {
    expect(receiptPageCss("80", 377)).toBe("@page { size: 80mm 110mm; margin: 0; }");
    expect(receiptPageCss("58", 10)).toBe("@page { size: 58mm 40mm; margin: 0; }");
  });

  it("knows the papers", () => {
    expect(isReceiptPaper("80")).toBe(true);
    expect(isReceiptPaper("a4")).toBe(false);
  });
});

describe("receiptPaperFrom", () => {
  it("keeps a known roll and falls back to 80 mm", () => {
    expect(receiptPaperFrom("58")).toBe("58");
    expect(receiptPaperFrom("80")).toBe("80");
    expect(receiptPaperFrom(null)).toBe("80");
    expect(receiptPaperFrom("a4")).toBe("80");
  });
});
