import "server-only";
import QRCode from "qrcode";
import type { Cycle, InvoiceStatus } from "@/lib/billing";
import { isUuid } from "@/lib/forms";
import { serviceClient } from "@/lib/supabase/server";

export type PaymentView = {
  id: string;
  number: number;
  status: InvoiceStatus;
  amount_paise: number;
  list_price_paise: number;
  discount_percent: number;
  cycle: Cycle;
  period_start: string;
  period_end: string;
  claimed_at: string | null;
  paid_at: string | null;
  utr: string;
  client_name: string;
  plan_name: string;
  seller_name: string;
  upi_id: string;
  payee_name: string;
  gstin: string;
};

export const isAccessKey = (value: string) => /^[0-9a-f]{64}$/.test(value);

/** What a client's pay page shows, only with the invoice's own key; null for a wrong id or key. */
export async function paymentFor(id: string, key: string): Promise<PaymentView | null> {
  if (!isUuid(id) || !isAccessKey(key)) return null;
  const { data, error } = await serviceClient().rpc("invoice_for_payment", { p_invoice: id, p_key: key });
  if (error) throw new Error(`SyncNine Console: a pay page couldn't be read (${error.code}).`);
  return (data as PaymentView | null) ?? null;
}

/** The QR code SVG for a UPI payment link (as TableNine). */
export function upiQrSvg(link: string) {
  return QRCode.toString(link, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
}
