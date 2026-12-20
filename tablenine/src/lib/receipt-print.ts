/**
 * Thermal receipt printing from the browser. A thermal printer feeds as much paper as the page is long, so a receipt
 * is printed alone on a page exactly as wide as the roll and as long as the receipt. Used for KOTs, staff invoices and
 * the guest's bill. Browser only.
 */
export const receiptPapers = ["80", "58"] as const;
export type ReceiptPaper = (typeof receiptPapers)[number];

export const receiptPaperNames: Record<ReceiptPaper, string> = { "80": "80 mm", "58": "58 mm" };

const pageWidthMm: Record<ReceiptPaper, number> = { "80": 80, "58": 58 };
const mmPerPx = 25.4 / 96;
/** Blank paper under the last line, so the cutter doesn't cut through it. */
const tailMm = 10;
const rootId = "tn-print-root";

export function isReceiptPaper(value: unknown): value is ReceiptPaper {
  return receiptPapers.some((paper) => paper === value);
}

/** A paper width from a link or a saved setting; anything else means the usual 80 mm roll. */
export function receiptPaperFrom(value: unknown): ReceiptPaper {
  return isReceiptPaper(value) ? value : "80";
}

/** The page rule for a receipt of this height on screen, in CSS pixels. */
export function receiptPageCss(paper: ReceiptPaper, heightPx: number) {
  const height = Math.max(40, Math.ceil(heightPx * mmPerPx) + tailMm);
  return `@page { size: ${pageWidthMm[paper]}mm ${height}mm; margin: 0; }`;
}

/** Removes what the last receipt print left behind. Call it before printing a full page as well. */
export function clearReceipt() {
  document.getElementById(rootId)?.remove();
  document.getElementById(`${rootId}-page`)?.remove();
  delete document.body.dataset.receipt;
}

/**
 * Prints a copy of `source` (an element with `data-receipt`) on its own, sized for the roll. In Chrome started with
 * --kiosk-printing this goes straight to the default printer with no dialog.
 */
export function printReceipt(source: HTMLElement, paper: ReceiptPaper) {
  clearReceipt();
  const root = document.createElement("div");
  root.id = rootId;
  root.dataset.paper = paper;
  const copy = source.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  for (const hidden of copy.querySelectorAll('[class*="print:hidden"]')) hidden.remove();
  root.appendChild(copy);
  document.body.appendChild(root);

  const page = document.createElement("style");
  page.id = `${rootId}-page`;
  page.textContent = receiptPageCss(paper, copy.getBoundingClientRect().height);
  document.head.appendChild(page);
  document.body.dataset.receipt = paper;

  window.addEventListener("afterprint", clearReceipt, { once: true });
  window.print();
}
