"use client";

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { printReceipt, type ReceiptPaper } from "@/lib/receipt-print";
import { type KotOrder, KotTicket } from "./KotTicket";

export type KotJob = { order: KotOrder; copy: number; printedAt: string; test?: boolean };

/** A short gap between tickets, so each one is its own print job and the printer cuts between them. */
const gapMs = 400;

/**
 * Prints kitchen tickets one at a time. Returns the hidden ticket to render once on the page, and `print`, which queues
 * a ticket and prints it on the given roll.
 */
export function useKotPrint() {
  const [job, setJob] = useState<KotJob | null>(null);
  const ticket = useRef<HTMLDivElement>(null);
  const queue = useRef<{ job: KotJob; paper: ReceiptPaper }[]>([]);
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let next = queue.current.shift(); next; next = queue.current.shift()) {
        const { job: current, paper } = next;
        flushSync(() => setJob(current));
        if (ticket.current) printReceipt(ticket.current, paper);
        await new Promise((resolve) => window.setTimeout(resolve, gapMs));
      }
    } finally {
      running.current = false;
    }
  }, []);

  const print = useCallback(
    (next: KotJob, paper: ReceiptPaper) => {
      queue.current.push({ job: next, paper });
      void run();
    },
    [run]
  );

  const node = (
    <div className="hidden" aria-hidden>
      {job && <KotTicket ref={ticket} order={job.order} copy={job.copy} printedAt={job.printedAt} test={job.test} />}
    </div>
  );

  return { node, print };
}
