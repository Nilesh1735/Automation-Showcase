import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { param } from "@/components/ui";
import { cycleNames, dateLabel, invoiceNumber, rupees } from "@/lib/billing";
import { paymentFor } from "@/lib/payment";

export const metadata: Metadata = { title: "Receipt", referrer: "no-referrer" };

/** The receipt for a paid link. Unpaid links go back to their pay page. */
export default async function Page(props: PageProps<"/pay/[id]/receipt">) {
  const { id } = await props.params;
  const key = param((await props.searchParams).k);
  const payment = await paymentFor(id, key);
  if (!payment) notFound();
  if (payment.status !== "paid") redirect(`/pay/${payment.id}?k=${key}`);
  const rows: [string, string][] = [
    ["Receipt number", invoiceNumber(payment.number)],
    [
      "Paid on",
      payment.paid_at
        ? dateLabel(new Date(payment.paid_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }))
        : ""
    ],
    ["From", payment.seller_name + (payment.gstin ? `, GSTIN ${payment.gstin}` : "")],
    ["Billed to", payment.client_name],
    ["For", `SyncNine ${payment.plan_name} plan, ${cycleNames[payment.cycle].toLowerCase()}`],
    ["Period", `${dateLabel(payment.period_start)} to ${dateLabel(payment.period_end)}`],
    ...(payment.discount_percent > 0
      ? ([
          ["Price", rupees(payment.list_price_paise)],
          ["Discount", `${payment.discount_percent}% off, ${rupees(payment.list_price_paise - payment.amount_paise)}`]
        ] as [string, string][])
      : []),
    ["Amount paid", rupees(payment.amount_paise)],
    ["Paid by", `UPI to ${payment.upi_id}${payment.utr ? `, reference ${payment.utr}` : ""}`]
  ];
  return (
    <main className="anc anc-signin-page">
      <div className="anc-signin">
        <div className="anc-signin-card">
          <Brand name="SyncNine" />
          <h1 style={{ marginTop: 24 }}>Receipt</h1>
          <dl className="anc-key-list">
            {rows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p>Thank you for your payment.</p>
        </div>
      </div>
    </main>
  );
}
