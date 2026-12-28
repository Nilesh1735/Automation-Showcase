import type { Metadata } from "next";
import Link from "next/link";
import { PaymentTable, type PaymentWithClient } from "@/components/PaymentRows";
import { Empty, Notice, Pill, Stats, ViewHead } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { dateLabel, rupees, statusNames, statusTone } from "@/lib/billing";
import { type ClientRow, clientList, getSettings, invoiceColumns, monthlyValue } from "@/lib/console";
import { staffClient } from "@/lib/db/server";
import { requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page() {
  await requireStaff();
  const [settings, clients, { data: claimData, error }] = await Promise.all([
    getSettings(),
    clientList(),
    staffClient()
      .from("invoices")
      .select(`${invoiceColumns}, clients(name)`)
      .eq("status", "client_says_paid")
      .order("claimed_at")
      .limit(50)
  ]);
  mustAnswer({ error });
  const claims = (claimData ?? []) as unknown as PaymentWithClient[];
  const count = (...statuses: ClientRow["status"][]) => clients.filter((item) => statuses.includes(item.status)).length;
  const paying = clients.filter(
    (item) => item.status === "active" || item.status === "due" || item.status === "overdue"
  );
  const values = paying.map((item) => monthlyValue(settings, item));
  const monthly = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const unpriced = values.some((value) => value === null);
  const attention = clients
    .filter((item) => item.status === "due" || item.status === "overdue" || item.status === "expired")
    .sort((a, b) => (a.covered_until ?? "").localeCompare(b.covered_until ?? ""));
  const noPrices = settings.monthly_price_paise === null && settings.yearly_price_paise === null;

  return (
    <div className="anc-social-view">
      <ViewHead
        title="Dashboard"
        text={`Every SyncNine client on the ${settings.plan_name} plan, who has paid, and who needs a reminder.`}
        actions={
          <Link className="anc-button anc-button-small" href="/clients#add-client">
            Add a client
          </Link>
        }
      />
      {noPrices && (
        <Notice href="/settings" link="Open Settings">
          Set the {settings.plan_name} plan&apos;s prices before making payment links.
        </Notice>
      )}
      {!settings.upi_id && (
        <Notice href="/settings" link="Open Settings">
          Add the UPI ID payments go to before making payment links.
        </Notice>
      )}
      <Stats
        label="Subscriptions"
        items={[
          ["Active", count("active", "due")],
          ["Free period", count("trial")],
          [`Due in ${settings.reminder_days} days`, count("due")],
          ["Overdue", count("overdue")],
          ["Paused or expired", count("paused", "expired", "unpaid")],
          [unpriced ? "Monthly income (some prices not set)" : "Monthly income", rupees(monthly)]
        ]}
      />
      <section className="anc-table-card" aria-labelledby="claims">
        <h2 id="claims">Payments to check</h2>
        <p className="anc-field-help">
          Clients who pressed &quot;I&apos;ve paid&quot;. Find the UPI reference in your UPI app, then mark it paid.
        </p>
        {claims.length === 0 ? (
          <Empty>Nothing to check right now.</Empty>
        ) : (
          <PaymentTable rows={claims} label="Payments to check" />
        )}
      </section>
      <section className="anc-table-card" aria-labelledby="attention">
        <h2 id="attention">Renewals</h2>
        <p className="anc-field-help">
          Due soon, overdue, or expired. An overdue client&apos;s SyncNine keeps working for {settings.grace_days} days
          after their paid time ends, then pauses.
        </p>
        {attention.length === 0 ? (
          <Empty>No renewals coming up.</Empty>
        ) : (
          <ul className="anc-rows">
            {attention.map((item) => (
              <li key={item.id}>
                <span>
                  <Link className="anc-inline-link" href={`/clients/${item.id}`}>
                    <strong>{item.name}</strong>
                  </Link>{" "}
                  <Pill tone={statusTone(item.status)}>{statusNames[item.status]}</Pill>
                  <span className="anc-table-sub">
                    {item.status === "due" ? "Paid until" : "Ended"} {dateLabel(item.covered_until)}
                  </span>
                </span>
                <Link className="anc-button anc-button-small anc-button-ghost" href={`/clients/${item.id}`}>
                  Open
                  <span className="visually-hidden"> {item.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
