import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { claimPaidAction } from "@/app/actions/pay";
import { ActionForm } from "@/components/ActionForm";
import { Brand } from "@/components/Brand";
import { param } from "@/components/ui";
import { cycleNames, dateLabel, invoiceNumber, rupees, upiPayLink } from "@/lib/billing";
import { memoryGate } from "@/lib/limiter";
import { paymentFor, upiQrSvg } from "@/lib/payment";
import { requestIp } from "@/lib/staff";

export const metadata: Metadata = { title: "Pay for SyncNine", referrer: "no-referrer" };

/** A client's pay page: the amount, a UPI QR and link to the seller's UPI ID, and "I've paid" with the reference. */
export default async function Page(props: PageProps<"/pay/[id]">) {
  const { id } = await props.params;
  const key = param((await props.searchParams).k);
  const ip = await requestIp();
  if (ip && !memoryGate("pay_page", ip, 30)) {
    return (
      <main className="anc anc-signin-page">
        <div className="anc-signin">
          <div className="anc-signin-card">
            <Brand name="SyncNine" />
            <h1 style={{ marginTop: 24 }}>Too many tries</h1>
            <p>Wait a minute, then open the payment link again.</p>
          </div>
        </div>
      </main>
    );
  }
  const payment = await paymentFor(id, key);
  if (!payment) notFound();
  const amount = rupees(payment.amount_paise);
  const period = `${dateLabel(payment.period_start)} to ${dateLabel(payment.period_end)}`;
  const link = upiPayLink({
    upiId: payment.upi_id,
    payeeName: payment.payee_name,
    amountPaise: payment.amount_paise,
    clientName: payment.client_name,
    number: payment.number
  });
  const qr = payment.status === "open" ? await upiQrSvg(link) : "";

  return (
    <main className="anc anc-signin-page">
      <div className="anc-signin">
        <div className="anc-signin-card">
          <Brand name="SyncNine" />
          <h1 style={{ marginTop: 24 }}>
            {payment.status === "paid"
              ? "Paid. Thank you."
              : payment.status === "cancelled"
                ? "Link cancelled"
                : `Pay ${amount}`}
          </h1>
          <dl className="anc-key-list">
            <div>
              <dt>For</dt>
              <dd>
                {payment.client_name}, SyncNine {payment.plan_name} plan ({cycleNames[payment.cycle].toLowerCase()})
              </dd>
            </div>
            <div>
              <dt>Period</dt>
              <dd>{period}</dd>
            </div>
            {payment.discount_percent > 0 && (
              <>
                <div>
                  <dt>Price</dt>
                  <dd>{rupees(payment.list_price_paise)}</dd>
                </div>
                <div>
                  <dt>Discount</dt>
                  <dd>
                    {payment.discount_percent}% off, {rupees(payment.list_price_paise - payment.amount_paise)}
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt>Amount</dt>
              <dd>{amount}</dd>
            </div>
            <div>
              <dt>Reference</dt>
              <dd>{invoiceNumber(payment.number)}</dd>
            </div>
          </dl>
          {payment.status === "open" && (
            <>
              <p>
                To {payment.payee_name}, UPI ID <strong className="anc-break">{payment.upi_id}</strong>
              </p>
              <p className="anc-upi-open">
                <a className="anc-button" href={link}>
                  Open UPI app
                </a>
              </p>
              <div
                className="anc-qr"
                role="img"
                aria-label={`UPI QR code to pay ${amount}`}
                // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is made on the server by the qrcode package
                dangerouslySetInnerHTML={{ __html: qr }}
              />
              <p>Scan with any UPI app. After paying, enter the 12-digit UPI reference from the payment details.</p>
              <ActionForm
                action={claimPaidAction}
                className="anc-signin-form"
                buttonClass="anc-button"
                submit="I've paid"
                busy="Sending..."
              >
                <input type="hidden" name="invoice" value={payment.id} />
                <input type="hidden" name="key" value={key} />
                <label htmlFor="utr">UPI reference (UTR)</label>
                <input
                  id="utr"
                  name="utr"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={20}
                  required
                  aria-describedby="utr-help"
                />
                <p id="utr-help" className="anc-signin-note">
                  {payment.seller_name} checks it and confirms your payment.
                </p>
              </ActionForm>
            </>
          )}
          {payment.status === "client_says_paid" && (
            <p role="status">
              Thanks. We&apos;ve got your UPI reference {payment.utr}. {payment.seller_name} will confirm the payment
              shortly. This page shows it once confirmed.
            </p>
          )}
          {payment.status === "paid" && (
            <p>
              <a className="anc-button" href={`/pay/${payment.id}/receipt?k=${key}`}>
                View receipt
              </a>
            </p>
          )}
          {payment.status === "cancelled" && (
            <p>This payment link no longer takes payments. Ask {payment.seller_name} for a new one.</p>
          )}
        </div>
      </div>
    </main>
  );
}
