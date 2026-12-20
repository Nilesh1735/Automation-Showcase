"use client";

import { Download, Printer } from "lucide-react";
import { useEffect, useRef } from "react";
import { clearReceipt, printReceipt, type ReceiptPaper, receiptPaperNames, receiptPapers } from "@/lib/receipt-print";

function printBill(paper: ReceiptPaper) {
  const bill = document.querySelector<HTMLElement>("[data-receipt]");
  if (bill) printReceipt(bill, paper);
}

function download(href: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * Guests get the bill as a PDF: it downloads as soon as the page opens, and Download bill fetches it again. Staff reach
 * this page from Print bill on the board (`staffPrint`), where it prints on that roll straight away, once, and keeps
 * the print buttons for another copy.
 */
export function BillActions({ pdfHref, staffPrint }: { pdfHref: string; staffPrint?: ReceiptPaper }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (staffPrint) printBill(staffPrint);
    else download(pdfHref);
  }, [pdfHref, staffPrint]);

  if (!staffPrint) {
    return (
      <a href={pdfHref} download className="btn btn-ink">
        <Download className="size-4" aria-hidden />
        Download bill
      </a>
    );
  }

  return (
    <>
      {receiptPapers.map((paper) => (
        <button key={paper} type="button" className="btn btn-ink" onClick={() => printBill(paper)}>
          <Printer className="size-4" aria-hidden />
          Print {receiptPaperNames[paper]}
        </button>
      ))}
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          clearReceipt();
          window.print();
        }}
      >
        Print A4
      </button>
    </>
  );
}
