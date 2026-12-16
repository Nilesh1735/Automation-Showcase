import "server-only";
import type { Order, Settings } from "@/lib/data";
import { upiPayLink, upiReady } from "@/lib/payments";
import { upiQrSvg } from "@/lib/qr";

export type UpiPanel = { link: string; qr: string; upiId: string; payee: string };

/** The UPI link and its QR code for an order the guest chose to pay by UPI, until it is paid. */
export async function upiPanel(
  order: Pick<Order, "number" | "total_paise" | "payment_method" | "payment_status">,
  settings: Pick<Settings, "pay_upi" | "upi_id" | "upi_name" | "restaurant_name">
): Promise<UpiPanel | null> {
  if (order.payment_method !== "upi" || order.payment_status === "paid" || order.payment_status === "refunded")
    return null;
  const upiId = settings.upi_id;
  if (!upiId || !upiReady({ pay_upi: true, upi_id: upiId })) return null;
  const payee = settings.upi_name || settings.restaurant_name;
  const link = upiPayLink({
    upiId,
    payeeName: payee,
    amountPaise: order.total_paise,
    restaurantName: settings.restaurant_name,
    orderNumber: order.number
  });
  return { link, qr: await upiQrSvg(link), upiId, payee };
}
