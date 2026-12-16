import { describe, expect, it } from "vitest";
import {
  cleanText,
  formatPaise,
  isHexColor,
  orderTotals,
  parseImageUrl,
  maskPhone,
  maxOrderUnits,
  nextStatus,
  normaliseIndianMobile,
  orderLabel,
  parseRupees,
  type PricedItem,
  priceCart,
  textOn
} from "@/lib/core";

const clean = (text: string) => text.replace(/\u00a0/g, " ");

describe("formatPaise", () => {
  it("drops decimals for whole rupees", () => {
    expect(clean(formatPaise(25000))).toBe("₹250");
  });
  it("groups in the Indian style", () => {
    expect(clean(formatPaise(12345600))).toBe("₹1,23,456");
    expect(clean(formatPaise(25025))).toBe("₹250.25");
  });
  it("shows two decimals for 25050 paise", () => {
    expect(clean(formatPaise(25050))).toBe("₹250.50");
  });
  it("formats zero", () => {
    expect(clean(formatPaise(0))).toBe("₹0");
  });
});

describe("parseRupees", () => {
  it("parses whole and decimal prices", () => {
    expect(parseRupees("250")).toBe(25000);
    expect(parseRupees("250.5")).toBe(25050);
    expect(parseRupees("250.50")).toBe(25050);
    expect(parseRupees("0.05")).toBe(5);
  });
  it("ignores the rupee sign, commas and spaces", () => {
    expect(parseRupees("₹ 1,250")).toBe(125000);
  });
  it("rejects things that are not prices", () => {
    for (const bad of ["", "abc", "-5", "1.234", "1.", ".5", "1234567", "1e3"]) expect(parseRupees(bad)).toBeNull();
  });
});

describe("normaliseIndianMobile", () => {
  it("accepts the common ways of writing a mobile number", () => {
    for (const input of [
      "9876543210",
      "+919876543210",
      "919876543210",
      "09876543210",
      "+91 98765 43210",
      "98765-43210"
    ]) {
      expect(normaliseIndianMobile(input)).toBe("+919876543210");
    }
  });
  it("rejects landlines, short, long and non-numeric input", () => {
    for (const input of ["02212345678", "5876543210", "987654321", "98765432101", "", "abcdefghij", "+449876543210"]) {
      expect(normaliseIndianMobile(input)).toBeNull();
    }
  });
});

describe("maskPhone", () => {
  it("hides the middle digits", () => {
    expect(maskPhone("+919876543210")).toBe("+91 98•••••210");
  });
  it("returns odd input unchanged", () => {
    expect(maskPhone("12345")).toBe("12345");
  });
});

const menu: PricedItem[] = [
  { id: "a", name: "Dal", veg: true, price_paise: 21900, available: true },
  { id: "b", name: "Naan", veg: true, price_paise: 6500, available: true },
  { id: "c", name: "Fish", veg: false, price_paise: 30000, available: false }
];

describe("priceCart", () => {
  it("prices from the server menu and adds tax", () => {
    const result = priceCart(
      [
        { itemId: "a", quantity: 2 },
        { itemId: "b", quantity: 1 }
      ],
      menu,
      5
    );
    expect(result.subtotal).toBe(50300);
    expect(result.tax).toBe(2515);
    expect(result.total).toBe(52815);
    expect(result.lines).toHaveLength(2);
    expect(result.unavailable).toEqual([]);
  });
  it("reports unknown and sold-out dishes and leaves them out", () => {
    const result = priceCart(
      [
        { itemId: "c", quantity: 1 },
        { itemId: "zzz", quantity: 1 },
        { itemId: "b", quantity: 1 }
      ],
      menu,
      0
    );
    expect(result.lines.map((line) => line.menu_item_id)).toEqual(["b"]);
    expect(result.unavailable).toEqual(["Fish", "An item"]);
    expect(result.total).toBe(6500);
  });
  it("merges duplicate lines", () => {
    const result = priceCart(
      [
        { itemId: "b", quantity: 1 },
        { itemId: "b", quantity: 2 }
      ],
      menu,
      0
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.quantity).toBe(3);
  });
  it("adds repeated lines together without cutting them, and reports the order's units", () => {
    const result = priceCart(
      [
        { itemId: "b", quantity: 40 },
        { itemId: "b", quantity: 40 },
        { itemId: "a", quantity: 3 }
      ],
      menu,
      0
    );
    expect(result.lines[0]?.quantity).toBe(80);
    expect(result.units).toBe(83);
    expect(result.units).toBeGreaterThan(maxOrderUnits);
  });
  it("skips zero, negative and non-numeric quantities and floors fractions", () => {
    const result = priceCart(
      [
        { itemId: "a", quantity: 0 },
        { itemId: "a", quantity: -2 },
        { itemId: "a", quantity: Number.NaN },
        { itemId: "b", quantity: 2.9 }
      ],
      menu,
      0
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.quantity).toBe(2);
  });
  it("rounds tax to the nearest paisa and ignores negative tax", () => {
    const item: PricedItem = {
      id: "x",
      name: "X",
      veg: true,
      price_paise: 1001,
      available: true
    };
    expect(priceCart([{ itemId: "x", quantity: 1 }], [item], 5).tax).toBe(50);
    expect(priceCart([{ itemId: "x", quantity: 1 }], [item], -5).tax).toBe(0);
  });
  it("handles an empty cart", () => {
    expect(priceCart([], menu, 5)).toMatchObject({
      lines: [],
      subtotal: 0,
      tax: 0,
      total: 0
    });
  });
});

describe("nextStatus", () => {
  it("follows the kitchen flow and stops at the end", () => {
    expect(nextStatus("placed")).toBe("preparing");
    expect(nextStatus("preparing")).toBe("ready");
    expect(nextStatus("ready")).toBe("served");
    expect(nextStatus("served")).toBeNull();
    expect(nextStatus("cancelled")).toBeNull();
  });
});

describe("orderLabel", () => {
  it("pads to three digits", () => {
    expect(orderLabel(7)).toBe("#007");
    expect(orderLabel(1234)).toBe("#1234");
  });
});

describe("cleanText", () => {
  it("collapses whitespace, trims and shortens", () => {
    expect(cleanText("  a \n\t b  ", 10)).toBe("a b");
    expect(cleanText("abcdefgh", 3)).toBe("abc");
    expect(cleanText(null, 5)).toBe("");
    expect(cleanText(undefined, 5)).toBe("");
  });

  it("drops soft hyphens, tag characters, word joiners and blank fillers", () => {
    expect(cleanText("A\u00adB\u{E0041}C\u2060D\u3164E\u2800F\u180eG\u034fH", 40)).toBe("ABCDEFGH");
    expect(cleanText("\u3164\u3164", 10)).toBe("");
  });

  it("drops control and text-direction characters but keeps emoji and Hindi", () => {
    expect(cleanText("no \u202eonion\u202c please\u0007", 40)).toBe("no onion please");
    expect(cleanText("\u200f\u2066Ravi\u2069\ufeff", 20)).toBe("Ravi");
    expect(cleanText("\u{1F468}\u200d\u{1F469} \u0930\u0935\u093f", 20)).toBe(
      "\u{1F468}\u200d\u{1F469} \u0930\u0935\u093f"
    );
  });

  it("drops the ignorable characters that showed as blank on the kitchen board", () => {
    expect(cleanText("A\u17b4B\u17b5C\u180bD\u180cE\u180dF\ufe00G\u{E0100}H", 40)).toBe("ABCDEFGH");
    expect(cleanText("\u17b4\u180b\ufe00\u{E0100}\u200b", 20)).toBe("");
    expect(cleanText("\u200d\u200c\ufe0f", 20)).toBe("");
    expect(cleanText("\u0301\u0301", 20)).toBe("");
  });

  it("keeps the emoji selector and keycaps", () => {
    expect(cleanText("\u2764\ufe0f 1\ufe0f\u20e3", 20)).toBe("\u2764\ufe0f 1\ufe0f\u20e3");
  });

  it("caps marks stacked on one letter", () => {
    const zalgo = `Z${"\u0336\u0489\u0353".repeat(20)}a`;
    expect(cleanText(zalgo, 200)).toBe("Z\u0336\u0489\u0353a");
    expect(cleanText("\u0915\u093c\u093f\u0902", 20)).toBe("\u0915\u093c\u093f\u0902");
  });

  it("never cuts through an emoji or leaves half of one", () => {
    const note = `${"x".repeat(199)}\u{1F600}tail`;
    const cut = cleanText(note, 200);
    expect(cut).toBe(`${"x".repeat(199)}\u{1F600}`);
    expect(cut.isWellFormed()).toBe(true);
    expect(cleanText(`${"x".repeat(199)}\u{1F468}\u200d\u{1F469}`, 200)).toBe("x".repeat(199));
    expect(cleanText("ab\ud83dcd", 10)).toBe("abcd");
  });

  it("counts length in code points, as the database does", () => {
    expect(Array.from(cleanText("\u{1F600}".repeat(300), 200))).toHaveLength(200);
  });
});

describe("isHexColor", () => {
  it("accepts six-digit hex only", () => {
    expect(isHexColor("#D51520")).toBe(true);
    expect(isHexColor("#d51520")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("D51520")).toBe(false);
    expect(isHexColor("#GGGGGG")).toBe(false);
  });
});

describe("textOn", () => {
  it("gives white on the brand red and dark on yellow", () => {
    expect(textOn("#D51520")).toBe("#ffffff");
    expect(textOn("#FFFF00")).toBe("#111111");
  });
  it("falls back to white for bad input", () => {
    expect(textOn("nope")).toBe("#ffffff");
  });
});

describe("parseImageUrl", () => {
  it("accepts site files and https links, and treats empty as no picture", () => {
    expect(parseImageUrl("/menu/dal-makhani.svg")).toEqual({ ok: true, value: "/menu/dal-makhani.svg" });
    expect(parseImageUrl(" https://images.example.com/dal.jpg ")).toEqual({
      ok: true,
      value: "https://images.example.com/dal.jpg"
    });
    expect(parseImageUrl("")).toEqual({ ok: true, value: null });
  });

  it("refuses other links", () => {
    for (const bad of ["javascript:alert(1)", "http://example.com/a.jpg", "//evil.example/a.png", "/menu/../x.svg"]) {
      expect(parseImageUrl(bad)).toEqual({ ok: false });
    }
    expect(parseImageUrl(`https://example.com/${"a".repeat(500)}`)).toEqual({ ok: false });
  });
});

describe("orderTotals", () => {
  it("takes the discount off before tax", () => {
    expect(orderTotals(53800, 5, 10)).toEqual({ discount: 5380, tax: 2421, total: 50841 });
  });

  it("charges full price without a discount", () => {
    expect(orderTotals(53800, 5, 0)).toEqual({ discount: 0, tax: 2690, total: 56490 });
  });

  it("keeps the discount between 0 and the whole bill", () => {
    expect(orderTotals(10000, 0, -5).discount).toBe(0);
    expect(orderTotals(10000, 0, 150)).toEqual({ discount: 10000, tax: 0, total: 0 });
  });
});
