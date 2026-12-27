import Link from "next/link";
import { markPaidAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { Pill, when } from "@/components/ui";
import { dateLabel, discountNote, invoiceNumber, invoiceStatusNames, rupees } from "@/lib/billing";
import { type InvoiceRow, timeZone } from "@/lib/console";

export type PaymentWithClient = InvoiceRow & { clients: { name: string } | null };

const ghost = "anc-button anc-button-small anc-button-ghost";

/** Payment links in a table, with Mark paid on those still waiting. Used by the dashboard and the Payments page. */
export function PaymentTable({ rows, label }: { rows: PaymentWithClient[]; label: string }) {
  const now = new Date();
  return (
    <div className="anc-table-wrap">
      <table className="anc-table anc-social-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Payment</th>
            <th scope="col">Period</th>
            <th scope="col">Amount</th>
            <th scope="col">Status</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const client = row.clients?.name ?? "Client";
            const waiting = row.status === "open" || row.status === "client_says_paid";
            return (
              <tr key={row.id}>
                <th scope="row">
                  <Link className="anc-inline-link" href={`/clients/${row.client_id}`}>
                    {client}
                  </Link>
                  <span className="anc-table-sub">
                    {invoiceNumber(row.number)}, made {when(row.created_at, timeZone, now)}
                  </span>
                </th>
                <td>
                  {dateLabel(row.period_start)} to {dateLabel(row.period_end)}
                </td>
                <td>
                  {rupees(row.amount_paise)}
                  {row.discount_percent > 0 && (
                    <span className="anc-table-sub">{discountNote(row.list_price_paise, row.discount_percent)}</span>
                  )}
                </td>
                <td>
                  <Pill tone={row.status === "client_says_paid" ? "red" : row.status === "paid" ? "ink" : "plain"}>
                    {invoiceStatusNames[row.status]}
                  </Pill>
                  {row.utr && <span className="anc-table-sub">UPI reference {row.utr}</span>}
                  {row.paid_at && <span className="anc-table-sub">Marked {when(row.paid_at, timeZone, now)}</span>}
                </td>
                <td>
                  {waiting && (
                    <ActionForm
                      action={markPaidAction}
                      className="anc-row-actions"
                      submit="Mark paid"
                      busy="Marking..."
                      buttonClass={row.status === "client_says_paid" ? "anc-button anc-button-small" : ghost}
                      confirm={`Mark ${invoiceNumber(row.number)} from ${client} paid (${rupees(row.amount_paise)})? Check the payment in your UPI app first.`}
                    >
                      <input type="hidden" name="invoice" value={row.id} />
                    </ActionForm>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
