import "server-only";
import { choiceLines, orderLabel, placeName } from "@/lib/core";
import { getBillForOrder, getOrderForDiner, getSettings } from "@/lib/data";
import { dinerMessage } from "@/lib/messages";
import { billDateTime, billLines, billPaymentText, gstSplit } from "@/lib/payments";
import type { BillPdfInput } from "@/lib/bill-pdf";

/**
 * Everything on the guest's bill, read with the order's access key like the status page. Shared by the bill page and
 * its PDF download, so both always say the same. Null when the key doesn't match.
 */
export async function guestBill(id: string, token: string) {
  const [order, settings] = await Promise.all([getOrderForDiner(id, token), getSettings()]);
  if (!order) return null;
  const invoice = order.invoice_id ? await getBillForOrder(order.invoice_id) : null;
  const billed = invoice && !invoice.voided_at ? invoice : null;
  const sharedBill = billed !== null && billed.kind !== "order";
  const bill = billLines(order);
  const rate = order.tax_percent === null ? settings.tax_percent : Number(order.tax_percent);
  const gst = gstSplit(bill.tax, rate, settings.tax_label);
  const title = sharedBill ? "Order summary" : billed && settings.gstin ? "Tax invoice" : "Bill";
  return { order, settings, billed, sharedBill, bill, gst, title };
}

export type GuestBill = NonNullable<Awaited<ReturnType<typeof guestBill>>>;

/** The bill as plain lines for the PDF. */
export function billPdfInput({ order, settings, billed, sharedBill, bill, gst, title }: GuestBill): BillPdfInput {
  const totals: BillPdfInput["totals"] = [{ label: "Subtotal", paise: bill.subtotal }];
  if (bill.discount > 0) totals.push({ label: dinerMessage("discountLine"), paise: -bill.discount });
  if (gst) {
    totals.push({ label: `CGST (${gst.rate})`, paise: gst.cgst }, { label: `SGST (${gst.rate})`, paise: gst.sgst });
  } else if (bill.tax > 0) {
    totals.push({ label: settings.tax_label, paise: bill.tax });
  }
  totals.push({ label: "Total", paise: bill.total, strong: true });

  const notes: string[] = [];
  if (sharedBill && billed) {
    notes.push(`This order was billed together with others on bill ${billed.number}. Ask the staff for that bill.`);
  }
  if (order.status === "cancelled") notes.push("This order was cancelled.");

  return {
    restaurant: settings.restaurant_name,
    address: settings.address ?? "",
    gstin: settings.gstin ?? "",
    title,
    details: [
      ...(billed ? ([["Bill no.", String(billed.number)]] as [string, string][]) : []),
      ["Order", orderLabel(order.number)],
      ["Date", billDateTime(order.created_at)],
      ["Place", placeName(order.table_label, order.pickup, order.room)]
    ],
    lines: bill.lines.map((line) => ({
      name: line.name,
      choices: choiceLines(line.choices),
      quantity: line.quantity,
      unitPaise: line.unit,
      amountPaise: line.amount
    })),
    totals,
    payment: billPaymentText(order.payment_method, order.payment_status, order.paid_via),
    notes,
    thanks: dinerMessage("orderThanks", { restaurant: settings.restaurant_name })
  };
}
