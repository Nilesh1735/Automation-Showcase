import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { formatPaise } from "@/lib/core";

/**
 * The guest's bill as a PDF to download: one narrow page, as long as the bill, laid out like a thermal receipt
 * (quantity, item, amount). Uses the PDF's built-in Helvetica, so it needs no font files; that font only covers
 * Western European letters, so the rupee sign is written "Rs." and anything else it can't draw becomes "?".
 * Pure: no network, no database.
 */
export type BillPdfInput = {
  restaurant: string;
  address: string;
  gstin: string;
  title: string;
  details: [string, string][];
  lines: { name: string; choices: string[]; quantity: number; unitPaise: number; amountPaise: number }[];
  totals: { label: string; paise: number; strong?: boolean }[];
  payment: string;
  notes: string[];
  thanks: string;
};

const pageWidth = 300;
const margin = 20;
const contentWidth = pageWidth - margin * 2;
const qtyWidth = 26;
const amountWidth = 70;
const ink = rgb(0.09, 0.094, 0.102);
const muted = rgb(0.384, 0.4, 0.427);

/** Characters Helvetica can draw (WinAnsi): printable ASCII, Latin-1 and a few typographic marks. */
const drawable = /[\x20-\x7E\u00A0-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2022\u2026\u20AC\u2122]/;

export function pdfText(text: string) {
  return Array.from(text.replace(/₹\s?/g, "Rs. ").replace(/\u2212/g, "-"))
    .map((char) => (drawable.test(char) ? char : "?"))
    .join("");
}

export function pdfMoney(paise: number) {
  const text = pdfText(formatPaise(Math.abs(paise)));
  return paise < 0 ? `-${text}` : text;
}

/** Splits text into lines that fit the width, breaking long words if they must. */
export function wrapText(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of pdfText(text).split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line) lines.push(line);
  }
  return lines;
}

type Draw =
  | { kind: "text"; text: string; x: number; y: number; size: number; bold?: boolean; muted?: boolean }
  | { kind: "rule"; y: number };

export async function billPdf(input: BillPdfInput) {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(pdfText(`${input.title} - ${input.restaurant}`));
  doc.setProducer("TableNine");
  doc.setCreator("TableNine");

  // Lay everything out top-down first (y grows downwards), then size the page to fit.
  const draws: Draw[] = [];
  let y = margin;
  const fontFor = (isBold?: boolean) => (isBold ? bold : regular);
  const centred = (text: string, size: number, options: { bold?: boolean; muted?: boolean } = {}) => {
    for (const line of wrapText(text, fontFor(options.bold), size, contentWidth)) {
      const width = fontFor(options.bold).widthOfTextAtSize(line, size);
      y += size + 3;
      draws.push({ kind: "text", text: line, x: (pageWidth - width) / 2, y, size, ...options });
    }
  };
  const row = (left: string, right: string, size: number, options: { bold?: boolean; muted?: boolean } = {}) => {
    const font = fontFor(options.bold);
    const rightText = pdfText(right);
    const rightWidth = font.widthOfTextAtSize(rightText, size);
    const leftLines = wrapText(left, font, size, contentWidth - rightWidth - 8);
    leftLines.forEach((line, index) => {
      y += size + 3;
      draws.push({ kind: "text", text: line, x: margin, y, size, ...options });
      if (index === 0)
        draws.push({ kind: "text", text: rightText, x: pageWidth - margin - rightWidth, y, size, ...options });
    });
  };
  const rule = () => {
    y += 7;
    draws.push({ kind: "rule", y });
    y += 2;
  };

  centred(input.restaurant, 14, { bold: true });
  if (input.address) centred(input.address, 9, { muted: true });
  if (input.gstin) centred(`GSTIN ${input.gstin}`, 9);
  y += 4;
  centred(input.title.toUpperCase(), 10, { bold: true });
  rule();
  for (const [name, value] of input.details) row(name, value, 9);
  rule();

  y += 12;
  draws.push({ kind: "text", text: "Qty", x: margin, y, size: 9, bold: true });
  draws.push({ kind: "text", text: "Item", x: margin + qtyWidth, y, size: 9, bold: true });
  const amountHead = bold.widthOfTextAtSize("Amount", 9);
  draws.push({ kind: "text", text: "Amount", x: pageWidth - margin - amountHead, y, size: 9, bold: true });
  rule();
  const itemWidth = contentWidth - qtyWidth - amountWidth;
  for (const line of input.lines) {
    const nameLines = wrapText(line.name, regular, 10, itemWidth);
    nameLines.forEach((text, index) => {
      y += 13;
      if (index === 0) {
        draws.push({ kind: "text", text: String(line.quantity), x: margin, y, size: 10 });
        const amount = pdfMoney(line.amountPaise);
        const width = regular.widthOfTextAtSize(amount, 10);
        draws.push({ kind: "text", text: amount, x: pageWidth - margin - width, y, size: 10 });
      }
      draws.push({ kind: "text", text, x: margin + qtyWidth, y, size: 10 });
    });
    for (const choice of line.choices) {
      for (const text of wrapText(choice, regular, 8, itemWidth)) {
        y += 11;
        draws.push({ kind: "text", text, x: margin + qtyWidth, y, size: 8, muted: true });
      }
    }
    if (line.quantity > 1) {
      y += 11;
      draws.push({
        kind: "text",
        text: `@ ${pdfMoney(line.unitPaise)}`,
        x: margin + qtyWidth,
        y,
        size: 8,
        muted: true
      });
    }
  }
  rule();
  for (const total of input.totals) {
    if (total.strong) rule();
    row(total.label, pdfMoney(total.paise), total.strong ? 12 : 9, { bold: total.strong });
  }
  rule();
  row(`Payment: ${input.payment}`, "", 9);
  for (const note of input.notes) row(note, "", 9, { muted: true });
  y += 8;
  centred(input.thanks, 9, { muted: true });
  y += margin;

  const height = Math.ceil(y);
  const page = doc.addPage([pageWidth, height]);
  for (const draw of draws) {
    if (draw.kind === "rule") {
      page.drawLine({
        start: { x: margin, y: height - draw.y },
        end: { x: pageWidth - margin, y: height - draw.y },
        thickness: 0.5,
        color: muted
      });
    } else {
      page.drawText(draw.text, {
        x: draw.x,
        y: height - draw.y,
        size: draw.size,
        font: fontFor(draw.bold),
        color: draw.muted ? muted : ink
      });
    }
  }
  return doc.save();
}
