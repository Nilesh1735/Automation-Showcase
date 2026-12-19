import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { dayReport, invoicesForDay, openBills } from "@/lib/admin-data";
import { indiaDate } from "@/lib/billing";
import { getSettings } from "@/lib/data";
import { canManage } from "@/lib/roles";
import { requireFrontDesk } from "@/lib/staff";
import { BillsList } from "./BillsList";
import { DayReport } from "./DayReport";
import { OpenBills } from "./OpenBills";

type Search = Promise<Record<string, string | string[] | undefined>>;

export const metadata = { title: "Billing" };

export default function BillingPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
        <Link href="/admin/billing/new" className="btn btn-primary">
          <Plus className="size-4" aria-hidden="true" />
          New order
        </Link>
      </div>
      <Suspense fallback={<BillingSkeleton />}>
        <Billing searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function BillingSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="h-32 animate-pulse rounded-2xl bg-line" />
      <div className="h-56 animate-pulse rounded-2xl bg-line" />
    </div>
  );
}

async function Billing({ searchParams }: { searchParams: Search }) {
  const staff = await requireFrontDesk();
  const query = await searchParams;
  const day = typeof query.day === "string" && query.day ? query.day : indiaDate(new Date());
  const manage = canManage(staff.role);
  const [groups, invoices, settings] = await Promise.all([openBills(), invoicesForDay(day), getSettings()]);

  return (
    <>
      <section aria-labelledby="open-bills" className="space-y-3">
        <h2 id="open-bills" className="text-lg font-semibold">
          Open bills
        </h2>
        <OpenBills groups={groups} canDiscount={manage} />
      </section>

      <section aria-labelledby="bills" className="space-y-3">
        <h2 id="bills" className="text-lg font-semibold">
          Bills
        </h2>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="bills-day" className="label">
              Day
            </label>
            <input id="bills-day" name="day" type="date" className="field" defaultValue={day} required />
          </div>
          <button type="submit" className="btn btn-ghost">
            Show
          </button>
        </form>
        {invoices ? (
          <BillsList invoices={invoices} />
        ) : (
          <p className="text-sm text-nonveg" role="alert">
            Choose a valid date.
          </p>
        )}
      </section>

      {manage && invoices && (
        <section aria-labelledby="day-report" className="space-y-3">
          <h2 id="day-report" className="text-lg font-semibold">
            Day report
          </h2>
          <DayReport report={dayReport(invoices)} day={day} gst={settings.tax_label.trim().toUpperCase() === "GST"} />
        </section>
      )}
    </>
  );
}
