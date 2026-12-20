"use client";

import { Printer } from "lucide-react";
import { clearReceipt, printReceipt, receiptPaperNames, receiptPapers } from "@/lib/receipt-print";

/** Prints the bill on a full page, or on an 80 mm or 58 mm thermal roll. */
export function PrintButton() {
  return (
    <>
      <button
        type="button"
        className="btn btn-ink"
        onClick={() => {
          clearReceipt();
          window.print();
        }}
      >
        <Printer className="size-4" aria-hidden />
        Print
      </button>
      {receiptPapers.map((paper) => (
        <button
          key={paper}
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            const bill = document.querySelector<HTMLElement>("[data-receipt]");
            if (bill) printReceipt(bill, paper);
          }}
        >
          Print {receiptPaperNames[paper]}
        </button>
      ))}
    </>
  );
}
