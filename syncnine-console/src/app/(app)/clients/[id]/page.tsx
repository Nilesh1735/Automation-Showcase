import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelClientAction, makeLicenceKeyAction, pauseClientAction, saveClientAction } from "@/app/actions/clients";
import { cancelLinkAction, markPaidAction, newPaymentLinkAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { ClientFields } from "@/components/ClientFields";
import { CopyText } from "@/components/CopyText";
import { LicenceKey } from "@/components/LicenceKey";
import { Empty, Notice, Pill, ViewHead, when } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import {
  cycleNames,
  dateLabel,
  discountNote,
  invoiceNumber,
  invoiceStatusNames,
  paymentMessage,
  payUrl,
  rupees,
  statusNames,
  statusTone,
  whatsappLink
} from "@/lib/billing";
import {
  type ClientRow,
  clientColumns,
  getSettings,
  type InvoiceRow,
  invoiceColumns,
  listPriceFor,
  offerPlacesUsed,
  priceFor,
  timeZone
} from "@/lib/console";
import { siteUrl } from "@/lib/env";
import { isUuid } from "@/lib/forms";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Client" };

const ghost = "anc-button anc-button-small anc-button-ghost";

const eventNames: Record<string, string> = {
  client_added: "Client added",
  details_changed: "Details changed",
  dates_changed: "Dates changed",
  link_made: "Payment link made",
  client_says_paid: "Client says paid",
  marked_paid: "Marked paid",
  link_cancelled: "Payment link cancelled",
  paused: "Paused",
  resumed: "Resumed",
  cancelled: "Subscription cancelled",
  reopened: "Subscription reopened",
  key_made: "New licence key made",
  offer_given: "Offer given",
  offer_ended: "Offer ended"
};

export default async function Page(props: PageProps<"/clients/[id]">) {
  await requireStaff();
  const { id } = await props.params;
  if (!isUuid(id)) notFound();
  const [settings, supabase, used] = await Promise.all([getSettings(), staffClient(), offerPlacesUsed()]);
  const [clientAnswer, invoiceAnswer, eventAnswer] = await Promise.all([
    supabase.from("client_overview").select(clientColumns).eq("id", id).maybeSingle(),
    supabase
      .from("invoices")
      .select(invoiceColumns)
      .eq("client_id", id)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("events")
      .select("id, kind, detail, created_at, staff(name)")
      .eq("client_id", id)
      .order("created_at", { ascending: false })
      .limit(40)
  ]);
  mustAnswer(clientAnswer, invoiceAnswer, eventAnswer);
  if (!clientAnswer.data) notFound();
  const client = clientAnswer.data as ClientRow;
  const invoices = (invoiceAnswer.data ?? []) as InvoiceRow[];
  const events = (eventAnswer.data ?? []) as unknown as {
    id: number;
    kind: string;
    detail: string;
    created_at: string;
    staff: { name: string } | null;
  }[];
  const waiting = invoices.find((item) => item.status === "open" || item.status === "client_says_paid");
  const site = siteUrl();
  const link = waiting ? payUrl(site, waiting.id, waiting.access_key) : "";
  const price = priceFor(settings, client);
  const listPrice = listPriceFor(settings, client.cycle);
  const discount = client.offer && listPrice !== null ? discountNote(listPrice, settings.offer_percent) : "";
  const cancelled = client.status === "cancelled";
  const now = new Date();
  const pausesAfter = client.covered_until
    ? new Date(Date.parse(`${client.covered_until}T00:00:00Z`) + settings.grace_days * 86_400_000)
        .toISOString()
        .slice(0, 10)
    : null;

  return (
    <div className="anc-social-view">
      <ViewHead
        title={client.name}
        text={`${settings.plan_name} plan, billed ${cycleNames[client.cycle].toLowerCase()}${price === null ? "" : ` at ${rupees(price)}${discount ? ` (${discount})` : ""}`}.`}
        actions={<Pill tone={statusTone(client.status)}>{statusNames[client.status]}</Pill>}
      />
      <p>
        <Link className="anc-inline-link" href="/clients">
          All clients
        </Link>
      </p>
      {price === null && !cancelled && (
        <Notice href="/settings" link="Open Settings">
          Set the {cycleNames[client.cycle].toLowerCase()} price before making a payment link.
        </Notice>
      )}
      <div className="anc-grid-2">
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="payment-link">
            <h2 id="payment-link">Payment link</h2>
            {waiting ? (
              <div className="anc-fields">
                <p>
                  <strong>
                    {invoiceNumber(waiting.number)}: {rupees(waiting.amount_paise)}
                  </strong>{" "}
                  <Pill tone={waiting.status === "client_says_paid" ? "red" : "plain"}>
                    {invoiceStatusNames[waiting.status]}
                  </Pill>
                </p>
                <p className="anc-field-help">
                  {waiting.discount_percent > 0 &&
                    `${discountNote(waiting.list_price_paise, waiting.discount_percent)}. `}
                  For {dateLabel(waiting.period_start)} to {dateLabel(waiting.period_end)}. Marking it paid sets the
                  period from that day, so a late payment doesn&apos;t lose days.
                  {waiting.utr &&
                    ` The client gave UPI reference ${waiting.utr}: find it in your UPI app before marking it paid.`}
                </p>
                <CopyText label="Pay link" value={link} />
                <div className="anc-form-actions">
                  <a
                    className="anc-button anc-button-small"
                    href={whatsappLink(
                      client.phone,
                      paymentMessage({
                        clientName: client.contact_name || client.name,
                        planName: settings.plan_name,
                        amountPaise: waiting.amount_paise,
                        discount: discountNote(waiting.list_price_paise, waiting.discount_percent),
                        periodStart: waiting.period_start,
                        periodEnd: waiting.period_end,
                        link
                      })
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Send on WhatsApp
                  </a>
                </div>
                <ActionForm
                  action={markPaidAction}
                  className="anc-row-actions"
                  submit="Mark paid"
                  busy="Marking..."
                  buttonClass={waiting.status === "client_says_paid" ? "anc-button anc-button-small" : ghost}
                  confirm={`Mark ${invoiceNumber(waiting.number)} paid (${rupees(waiting.amount_paise)})? Check the payment in your UPI app first.`}
                >
                  <input type="hidden" name="invoice" value={waiting.id} />
                </ActionForm>
                <ActionForm
                  action={cancelLinkAction}
                  className="anc-row-actions"
                  submit="Cancel link"
                  busy="Cancelling..."
                  buttonClass={ghost}
                  confirm="Cancel this payment link? It stops taking payments."
                >
                  <input type="hidden" name="invoice" value={waiting.id} />
                </ActionForm>
              </div>
            ) : cancelled ? (
              <p className="anc-field-help">This subscription is cancelled. Reopen it to make a payment link.</p>
            ) : (
              <ActionForm action={newPaymentLinkAction} submit="New payment link" busy="Making...">
                <input type="hidden" name="client" value={client.id} />
                <p className="anc-field-help">
                  For the next {client.cycle === "yearly" ? "year" : "month"}
                  {client.covered_until ? `, after ${dateLabel(client.covered_until)}` : ""}
                  {price === null ? "" : `, ${rupees(price)}${discount ? ` (${discount})` : ""}`}. The client scans a
                  UPI QR on the link and pays {settings.upi_id}.
                </p>
              </ActionForm>
            )}
          </section>
          <section className="anc-box" aria-labelledby="subscription">
            <h2 id="subscription">Subscription</h2>
            <dl className="anc-key-list">
              <div>
                <dt>Status</dt>
                <dd>{statusNames[client.status]}</dd>
              </div>
              {client.free_until && (
                <div>
                  <dt>Free until</dt>
                  <dd>{dateLabel(client.free_until)}</dd>
                </div>
              )}
              <div>
                <dt>Paid until</dt>
                <dd>{dateLabel(client.paid_until) || "Not paid yet"}</dd>
              </div>
              {pausesAfter && !cancelled && !client.paused && (
                <div>
                  <dt>Copy pauses after</dt>
                  <dd>{dateLabel(pausesAfter)}, unless paid</dd>
                </div>
              )}
              <div>
                <dt>Last payment</dt>
                <dd>{client.last_paid_at ? when(client.last_paid_at, timeZone, now) : "None yet"}</dd>
              </div>
            </dl>
            <div className="anc-form-actions">
              {!cancelled && (
                <ActionForm
                  action={pauseClientAction}
                  className="anc-row-actions"
                  submit={client.paused ? "Resume" : "Pause"}
                  busy="Saving..."
                  buttonClass={ghost}
                  confirm={
                    client.paused ? undefined : `Pause ${client.name}? Their copy stops sending until you resume it.`
                  }
                >
                  <input type="hidden" name="client" value={client.id} />
                  <input type="hidden" name="pause" value={client.paused ? "false" : "true"} />
                </ActionForm>
              )}
              <ActionForm
                action={cancelClientAction}
                className="anc-row-actions"
                submit={cancelled ? "Reopen" : "Cancel subscription"}
                busy="Saving..."
                buttonClass={ghost}
                confirm={
                  cancelled
                    ? undefined
                    : `Cancel ${client.name}'s subscription? Their copy stops sending, and any waiting payment link is cancelled.${client.offer ? " They also lose their place in the offer." : ""}`
                }
              >
                <input type="hidden" name="client" value={client.id} />
                <input type="hidden" name="cancel" value={cancelled ? "false" : "true"} />
              </ActionForm>
            </div>
          </section>
          <section className="anc-box" aria-labelledby="connect">
            <h2 id="connect">Connect their copy</h2>
            <p className="anc-field-help">
              Their copy checks in every hour, shows a reminder when payment is due, and pauses sending once the grace
              days are over. Set these two values on their copy. Last check-in:{" "}
              {client.licence_checked_at ? when(client.licence_checked_at, timeZone, now) : "not yet"}.
            </p>
            <CopyText label="CONSOLE_URL (in wrangler.jsonc vars)" value={site} />
            <LicenceKey action={makeLicenceKeyAction} clientId={client.id} hasKey={client.has_licence} />
          </section>
        </div>
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="details">
            <h2 id="details">Details</h2>
            <ActionForm action={saveClientAction} submit="Save details">
              <input type="hidden" name="client" value={client.id} />
              <ClientFields
                client={client}
                offer={{ percent: settings.offer_percent, places: settings.offer_places, used }}
              />
            </ActionForm>
          </section>
        </div>
      </div>
      <section className="anc-table-card" aria-labelledby="history">
        <h2 id="history">Payments</h2>
        {invoices.length === 0 ? (
          <Empty>No payment links yet.</Empty>
        ) : (
          <div className="anc-table-wrap">
            <table className="anc-table anc-social-table">
              <thead>
                <tr>
                  <th scope="col">Number</th>
                  <th scope="col">Period</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Receipt</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      {invoiceNumber(item.number)}
                      <span className="anc-table-sub">Made {when(item.created_at, timeZone, now)}</span>
                    </th>
                    <td>
                      {dateLabel(item.period_start)} to {dateLabel(item.period_end)}
                    </td>
                    <td>
                      {rupees(item.amount_paise)}
                      {item.discount_percent > 0 && (
                        <span className="anc-table-sub">
                          {discountNote(item.list_price_paise, item.discount_percent)}
                        </span>
                      )}
                    </td>
                    <td>
                      <Pill
                        tone={item.status === "paid" ? "ink" : item.status === "client_says_paid" ? "red" : "plain"}
                      >
                        {invoiceStatusNames[item.status]}
                      </Pill>
                      {item.utr && <span className="anc-table-sub">UPI reference {item.utr}</span>}
                      {item.paid_at && <span className="anc-table-sub">{when(item.paid_at, timeZone, now)}</span>}
                    </td>
                    <td>
                      {item.status === "paid" && (
                        <a
                          className="anc-inline-link"
                          href={`/pay/${item.id}/receipt?k=${item.access_key}`}
                          target="_blank"
                          rel="noopener"
                        >
                          Receipt
                          <span className="visually-hidden"> for {invoiceNumber(item.number)}</span>
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="anc-box" aria-labelledby="activity">
        <h2 id="activity">Activity</h2>
        {events.length === 0 ? (
          <Empty>Nothing yet.</Empty>
        ) : (
          <ul className="anc-rows">
            {events.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>{eventNames[item.kind] ?? item.kind}</strong>
                  {item.detail && <span className="anc-table-sub">{item.detail}</span>}
                </span>
                <span className="anc-table-sub">
                  {when(item.created_at, timeZone, now)}
                  {item.staff?.name ? `, ${item.staff.name}` : item.kind === "client_says_paid" ? ", client" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
