import { isReceiptPaper, type ReceiptPaper } from "@/lib/receipt-print";

/**
 * Kitchen tickets (KOT). Each device remembers whether it is the kitchen printer and its paper width; the database
 * records every print (record_kot), so one order's automatic ticket prints once however many screens are open.
 * Safe in the browser.
 */
export type KotPrinter = { auto: boolean; paper: ReceiptPaper };
export type KotPrint = { order_id: string; auto: boolean; printed_at: string };
export type KotState = { copies: number; lastAt: string };

export const kotPrinterKey = "tablenine.kotPrinter";
export const defaultKotPrinter: KotPrinter = { auto: false, paper: "80" };

/**
 * This device's printer setting, from local storage. Anything unreadable means no automatic printing, except on the
 * kitchen's screens, which always print new orders by themselves.
 */
export function readKotPrinter(stored: string | null, kitchen = false): KotPrinter {
  const setting = readSaved(stored);
  return kitchen ? { ...setting, auto: true } : setting;
}

function readSaved(stored: string | null): KotPrinter {
  if (!stored) return defaultKotPrinter;
  try {
    const value = JSON.parse(stored) as Partial<KotPrinter>;
    return {
      auto: value.auto === true,
      paper: isReceiptPaper(value.paper) ? value.paper : defaultKotPrinter.paper
    };
  } catch {
    return defaultKotPrinter;
  }
}

/** How many tickets each order has had, and when the last one printed. */
export function kotStates(prints: readonly KotPrint[]) {
  const states = new Map<string, KotState>();
  for (const print of prints) {
    const state = states.get(print.order_id);
    if (!state) states.set(print.order_id, { copies: 1, lastAt: print.printed_at });
    else {
      state.copies += 1;
      if (print.printed_at > state.lastAt) state.lastAt = print.printed_at;
    }
  }
  return states;
}

/**
 * The orders this device should print by itself: new ones with no ticket yet that it hasn't already asked about.
 * The database has the last word, so two printers asking for the same order still print it once.
 */
export function ordersToAutoPrint<T extends { id: string; status: string }>(
  orders: readonly T[],
  printed: ReadonlyMap<string, KotState>,
  asked: ReadonlySet<string>
) {
  return orders
    .filter((order) => order.status === "placed" && !printed.has(order.id) && !asked.has(order.id))
    .reverse();
}
