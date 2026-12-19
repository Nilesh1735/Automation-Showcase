import { describe, expect, it } from "vitest";
import {
  csvCell,
  csvRow,
  indiaDate,
  indiaDayRange,
  invoiceFy,
  roomCharges,
  rupeesCell,
  type SettleOrder,
  settleTotals,
  stayNights
} from "@/lib/billing";

describe("indiaDate", () => {
  it("moves to the next India day at 18:30 UTC", () => {
    expect(indiaDate(new Date("2026-12-19T18:29:59Z"))).toBe("2026-12-19");
    expect(indiaDate(new Date("2026-12-19T18:30:00Z"))).toBe("2026-12-20");
  });
});

describe("invoiceFy", () => {
  it("ends the year at the last minute of 31 March India time", () => {
    expect(invoiceFy(new Date("2027-03-31T18:29:00Z"))).toBe("26-27");
    expect(invoiceFy(new Date("2027-03-31T18:30:00Z"))).toBe("27-28");
  });

  it("puts a January date in the year that started the April before", () => {
    expect(invoiceFy(new Date("2027-01-15T10:00:00Z"))).toBe("26-27");
    expect(invoiceFy(new Date("2026-12-19T10:00:00Z"))).toBe("26-27");
    expect(invoiceFy(new Date("2026-04-01T00:00:00Z"))).toBe("26-27");
  });
});

describe("indiaDayRange", () => {
  it("gives 24 hours starting 18:30 UTC the day before", () => {
    expect(indiaDayRange("2026-12-19")).toEqual({ from: "2026-12-18T18:30:00.000Z", to: "2026-12-19T18:30:00.000Z" });
    const range = indiaDayRange("2026-03-01");
    expect(Date.parse(range?.to ?? "") - Date.parse(range?.from ?? "")).toBe(24 * 60 * 60_000);
  });

  it("refuses malformed or impossible days", () => {
    for (const day of ["2026-02-30", "2026-13-01", "26-01-01", ""]) expect(indiaDayRange(day)).toBeNull();
  });

  it("accepts a leap day only in a leap year", () => {
    expect(indiaDayRange("2028-02-29")).not.toBeNull();
    expect(indiaDayRange("2027-02-29")).toBeNull();
  });
});

const order = (over: Partial<SettleOrder> = {}): SettleOrder => ({
  subtotal_paise: 10000,
  discount_paise: 0,
  tax_paise: 500,
  tax_percent: 5,
  ...over
});

describe("settleTotals", () => {
  it("sums orders and keeps each order's own tax without a discount", () => {
    const result = settleTotals([
      order(),
      order({ subtotal_paise: 2000, discount_paise: 200, tax_paise: 90, tax_percent: 12 })
    ]);
    expect(result).toEqual({ ok: true, subtotal: 12000, discount: 200, tax: 590, total: 12000 - 200 + 590 });
  });

  it("works tax out again at the shared rate after a discount, rounding", () => {
    expect(settleTotals([order()], 1000)).toEqual({ ok: true, subtotal: 10000, discount: 1000, tax: 450, total: 9450 });
    expect(settleTotals([order({ subtotal_paise: 1000, tax_paise: 25, tax_percent: 2.5 })], 1)).toMatchObject({
      tax: 25,
      total: 999 + 25
    });
    expect(settleTotals([order({ subtotal_paise: 1001, tax_paise: 25, tax_percent: 2.5 })], 1)).toMatchObject({
      tax: 25
    });
  });

  it("accepts a rate stored as text", () => {
    expect(settleTotals([order({ tax_percent: "5.00" })], 1000)).toMatchObject({ ok: true, tax: 450 });
  });

  it("counts discounts already on the orders", () => {
    expect(settleTotals([order({ discount_paise: 1000 })], 1000)).toMatchObject({
      ok: true,
      discount: 2000,
      tax: 400,
      total: 8400
    });
  });

  it("allows a discount equal to the taxable amount and refuses more", () => {
    expect(settleTotals([order()], 10000)).toEqual({ ok: true, subtotal: 10000, discount: 10000, tax: 0, total: 0 });
    expect(settleTotals([order()], 10001)).toEqual({ ok: false, error: "The discount is more than the bill." });
  });

  it("refuses a discount when rates differ or the rate is unknown", () => {
    const changed = "The tax rate changed between these orders, so a discount can't be shared.";
    expect(settleTotals([order(), order({ tax_percent: 12 })], 100)).toEqual({ ok: false, error: changed });
    expect(settleTotals([order({ tax_percent: null })], 100)).toEqual({ ok: false, error: changed });
    expect(settleTotals([order({ tax_percent: null }), order()], 100)).toEqual({ ok: false, error: changed });
  });

  it("still sums mixed or null rates when there is no discount", () => {
    expect(settleTotals([order(), order({ tax_percent: null })])).toMatchObject({ ok: true, tax: 1000 });
  });

  it("refuses no orders", () => {
    expect(settleTotals([])).toEqual({ ok: false, error: "Choose the orders to bill." });
  });

  it("refuses a negative or fractional discount", () => {
    expect(settleTotals([order()], -1)).toEqual({ ok: false, error: "Enter a valid discount." });
    expect(settleTotals([order()], 10.5)).toEqual({ ok: false, error: "Enter a valid discount." });
    expect(settleTotals([order()], Number.NaN)).toEqual({ ok: false, error: "Enter a valid discount." });
  });
});

describe("csvCell", () => {
  it("quotes semicolons, the separator in some spreadsheet locales", () => {
    expect(csvCell("x;=HYPERLINK(1)")).toBe('"x;=HYPERLINK(1)"');
  });

  it("prefixes an apostrophe on text a spreadsheet would run", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("\tx")).toBe("'\tx");
    expect(csvCell("\rx")).toBe(`"'\nx"`);
    expect(csvCell("\nx")).toBe(`"'\nx"`);
  });

  it("doubles quotes and quotes commas and newlines", () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });

  it("normalises CRLF and lone CR to LF", () => {
    expect(csvCell("a\r\nb")).toBe('"a\nb"');
    expect(csvCell("a\rb")).toBe('"a\nb"');
  });

  it("writes numbers plain and null or undefined as empty", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(12.5)).toBe("12.5");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
    expect(csvCell("plain")).toBe("plain");
  });
});

describe("csvRow", () => {
  it("joins escaped cells with commas", () => {
    expect(csvRow(["a", 1, null, "b,c", "=x", undefined])).toBe(`a,1,,"b,c",'=x,`);
  });
});

describe("rupeesCell", () => {
  it("writes paise as rupees with two decimals", () => {
    expect(rupeesCell(0)).toBe("0.00");
    expect(rupeesCell(5)).toBe("0.05");
    expect(rupeesCell(100)).toBe("1.00");
    expect(rupeesCell(123456)).toBe("1234.56");
    expect(rupeesCell(-250)).toBe("-2.50");
  });
});

describe("room charges", () => {
  it("counts nights by India calendar dates, at least one, as stay_nights() does", () => {
    expect(stayNights("2026-12-19T04:30:00Z", new Date("2026-12-19T12:00:00Z"))).toBe(1);
    expect(stayNights("2026-12-19T18:00:00Z", new Date("2026-12-19T19:00:00Z"))).toBe(1);
    expect(stayNights("2026-12-19T04:30:00Z", new Date("2026-12-21T03:30:00Z"))).toBe(2);
    expect(stayNights("2026-03-31T10:00:00Z", new Date("2026-04-01T10:00:00Z"))).toBe(1);
  });

  it("adds tax on the nights, rounding a half paisa up", () => {
    expect(roomCharges(2, 100000, 5)).toEqual({ nights: 2, rate: 100000, charge: 200000, tax: 10000, total: 210000 });
    expect(roomCharges(1, 10, 5).tax).toBe(1);
    expect(roomCharges(1, 333333, "2.55").tax).toBe(8500);
    expect(roomCharges(3, 0, 12)).toEqual({ nights: 3, rate: 0, charge: 0, tax: 0, total: 0 });
  });
});
