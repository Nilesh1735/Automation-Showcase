import type { Metadata } from "next";
import Link from "next/link";
import { PaymentTable, type PaymentWithClient } from "@/components/PaymentRows";
import { Empty, param, Stats, ViewHead } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { type InvoiceStatus, rupees } from "@/lib/billing";
import { invoiceColumns } from "@/lib/console";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payments" };

const filters: [string, string, InvoiceStatus[]][] = [
  ["waiting", "Waiting", ["client_says_paid", "open"]],
  ["paid", "Paid", ["paid"]],
  ["cancelled", "Cancelled", ["cancelled"]]
];

const order: Record<InvoiceStatus, number> = { client_says_paid: 0, open: 1, paid: 2, cancelled: 3 };

/** India's month so far, for the "received this month" total. */
function monthStart(now: Date) {
  const day = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return new Date(`${day.slice(0, 8)}01T00:00:00+05:30`).toISOString();
}

export default async function Page(props: PageProps<"/payments">) {
  await requireStaff();
  const query = await props.searchParams;
  const show = filters.find(([id]) => id === param(query.show)) ?? filters[0];
  const supabase = await staffClient();
  const now = new Date();
  const [{ data, error }, { data: monthData, error: monthError }] = await Promise.all([
    supabase
      .from("invoices")
      .select(`${invoiceColumns}, clients(name)`)
      .in("status", show?.[2] ?? [])
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("invoices").select("amount_paise").eq("status", "paid").gte("paid_at", monthStart(now)).limit(5000)
  ]);
  mustAnswer({ error }, { error: monthError });
  const rows = ((data ?? []) as unknown as PaymentWithClient[]).sort((a, b) => order[a.status] - order[b.status]);
  const received = (monthData ?? []).reduce((sum, row) => sum + Number(row.amount_paise), 0);

  return (
    <div className="anc-social-view">
      <ViewHead
        title="Payments"
        text="Every payment link. Clients who say they've paid come first: check the UPI reference in your UPI app, then mark it paid."
      />
      <Stats
        label="This month"
        items={[
          ["Received this month", rupees(received)],
          ["Payments this month", (monthData ?? []).length]
        ]}
      />
      <nav className="anc-filters" aria-label="Show payments">
        {filters.map(([id, label]) => (
          <Link
            key={id}
            className={`anc-button anc-button-small${show?.[0] === id ? "" : " anc-button-ghost"}`}
            href={id === "waiting" ? "/payments" : `/payments?show=${id}`}
            aria-current={show?.[0] === id ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <section className="anc-table-card" aria-labelledby="payment-list">
        <h2 id="payment-list" className="visually-hidden">
          Payments
        </h2>
        {rows.length === 0 ? (
          <Empty>
            {show?.[0] === "waiting" ? "No payment links waiting. Make one on a client's page." : "None yet."}
          </Empty>
        ) : (
          <PaymentTable rows={rows} label="Payments" />
        )}
        {rows.length >= 200 && (
          <p className="anc-field-help">Showing the newest 200. Older ones are on each client&apos;s page.</p>
        )}
      </section>
    </div>
  );
}
