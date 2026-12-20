import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { type BillPdfInput, billPdf, pdfMoney, pdfText, wrapText } from "../src/lib/bill-pdf";

const sample: BillPdfInput = {
  restaurant: "Client Name",
  address: "Street 1\nCity",
  gstin: "",
  title: "Bill",
  details: [
    ["Order", "#076"],
    ["Date", "20 Dec 2026, 1:23 pm"],
    ["Place", "Table 1"]
  ],
  lines: [
    { name: "Paneer Tikka", choices: [], quantity: 1, unitPaise: 24900, amountPaise: 24900 },
    {
      name: "A very long item name that has to wrap onto a second line on the narrow page",
      choices: ["Size: Large"],
      quantity: 2,
      unitPaise: 6500,
      amountPaise: 13000
    }
  ],
  totals: [
    { label: "Subtotal", paise: 37900 },
    { label: "Welcome discount", paise: -3790 },
    { label: "GST", paise: 1705 },
    { label: "Total", paise: 35815, strong: true }
  ],
  payment: "To pay at the counter",
  notes: [],
  thanks: "Thank you for ordering at Client Name."
};

describe("pdfText", () => {
  it("writes the rupee sign as Rs. and replaces what Helvetica can't draw", () => {
    expect(pdfText("₹249")).toBe("Rs. 249");
    expect(pdfText("Café − 2")).toBe("Café - 2");
    expect(pdfText("पनीर")).toBe("????");
  });

  it("formats money, keeping a minus for discounts", () => {
    expect(pdfMoney(24900)).toBe("Rs. 249");
    expect(pdfMoney(-3790)).toBe("-Rs. 37.90");
  });
});

describe("wrapText", () => {
  it("keeps every line inside the width, breaking long words", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText(`Short words then ${"x".repeat(80)}`, font, 10, 120);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(font.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(120);
    expect(lines.join("").replace(/\s/g, "")).toBe(`Shortwordsthen${"x".repeat(80)}`);
  });
});

describe("billPdf", () => {
  it("makes a one-page PDF as long as the bill", async () => {
    const bytes = await billPdf(sample);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBe(300);
    expect(height).toBeGreaterThan(250);

    const longer = await PDFDocument.load(
      await billPdf({ ...sample, lines: [...sample.lines, ...sample.lines, ...sample.lines] })
    );
    expect(longer.getPage(0).getSize().height).toBeGreaterThan(height);
  });

  it("never fails on text Helvetica can't draw", async () => {
    await expect(billPdf({ ...sample, restaurant: "होटल 🍛", thanks: "धन्यवाद" })).resolves.toBeInstanceOf(Uint8Array);
  });
});
