import "server-only";
import { after } from "next/server";
import { siteUrl, whatsappBillTemplate, whatsappConfig } from "@/lib/env";
import { billSummaryText, billTemplateValues, type PaymentMethod, whatsAppShareLink } from "@/lib/payments";
import type { ReceiptPaper } from "@/lib/receipt-print";
import { serviceClient } from "@/lib/supabase/server";
import { sendWhatsAppBill } from "@/lib/whatsapp";

/** The guest's bill page, opened with the order's access key like the status page. */
export function billUrl(orderId: string, token: string) {
  return `${siteUrl()}/o/${orderId}/bill?k=${token}`;
}

/**
 * The bill page for staff to print an order's bill on a thermal roll, as a path so it opens on whichever address the
 * board is on. Null when the order has no access key. Server only: the key never sits in the board.
 */
export async function staffBillPrintPath(orderId: string, paper: ReceiptPaper) {
  const { data } = await serviceClient().from("order_access").select("token").eq("order_id", orderId).maybeSingle();
  const token = typeof data?.token === "string" ? data.token : null;
  return token ? `/o/${orderId}/bill?k=${token}&print=${paper}` : null;
}

type BillOrder = {
  id: string;
  number: number;
  total_paise: number;
  payment_method: PaymentMethod;
  payment_status: string;
  guests: { phone: string } | { phone: string }[] | null;
  order_access: { token: string } | { token: string }[] | null;
};

const one = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);

/** An order with its guest's checked number and its access key. Server only: it holds both. */
async function billOrder(orderId: string) {
  const db = serviceClient();
  const [{ data }, { data: settings }] = await Promise.all([
    db
      .from("orders")
      .select("id, number, total_paise, payment_method, payment_status, guests(phone), order_access(token)")
      .eq("id", orderId)
      .maybeSingle(),
    db.from("settings").select("restaurant_name").single()
  ]);
  const order = data as unknown as BillOrder | null;
  const token = order ? one(order.order_access)?.token : null;
  if (!order || !token) return null;
  return {
    order,
    phone: one(order.guests)?.phone ?? null,
    url: billUrl(order.id, token),
    restaurantName: (settings as { restaurant_name?: string } | null)?.restaurant_name ?? ""
  };
}

/**
 * Sends the bill link on WhatsApp once an order is paid, when the guest checked their number and the bill template
 * is set up. Best effort: called after the response, and a failure only logs its status.
 */
export async function sendPaidBill(orderId: string) {
  if (!whatsappConfig() || !whatsappBillTemplate()) return;
  try {
    const bill = await billOrder(orderId);
    if (!bill?.phone || bill.order.payment_status !== "paid") return;
    await sendWhatsAppBill(
      bill.phone,
      billTemplateValues({
        restaurantName: bill.restaurantName,
        orderNumber: bill.order.number,
        totalPaise: bill.order.total_paise,
        billUrl: bill.url
      })
    );
  } catch {
    console.error("WhatsApp bill not sent (lookup failed)");
  }
}

/** Queues the paid bill's WhatsApp message to run after the response, so marking an order paid never waits on it. */
export function sendBillWhenPaid(orderId: string) {
  if (!whatsappConfig() || !whatsappBillTemplate()) return;
  after(() => sendPaidBill(orderId));
}

/** The wa.me link staff open to send the bill from their own WhatsApp, or null when the guest gave no number. */
export async function staffBillWhatsAppLink(orderId: string) {
  const bill = await billOrder(orderId);
  if (!bill?.phone) return null;
  const text = billSummaryText({
    restaurantName: bill.restaurantName,
    orderNumber: bill.order.number,
    totalPaise: bill.order.total_paise,
    paid: bill.order.payment_status === "paid" ? bill.order.payment_method : null,
    billUrl: bill.url
  });
  return whatsAppShareLink(text, bill.phone);
}
