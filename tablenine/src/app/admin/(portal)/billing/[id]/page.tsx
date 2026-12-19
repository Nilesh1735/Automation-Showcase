import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getInvoice } from "@/lib/admin-data";
import { getSettings } from "@/lib/data";
import { canManage } from "@/lib/roles";
import { requireFrontDesk } from "@/lib/staff";
import { InvoiceActions } from "./InvoiceActions";
import { InvoiceView } from "./InvoiceView";

type Params = Promise<{ id: string }>;

export const metadata = { title: "Bill" };

export default function InvoicePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-xl animate-pulse rounded-2xl bg-line" aria-hidden="true" />}>
      <Invoice params={params} />
    </Suspense>
  );
}

async function Invoice({ params }: { params: Params }) {
  const [staff, { id }] = await Promise.all([requireFrontDesk(), params]);
  const [found, settings] = await Promise.all([getInvoice(id), getSettings()]);
  if (!found) notFound();
  const { invoice, orders } = found;
  return (
    <InvoiceView
      invoice={invoice}
      orders={orders}
      restaurant={{
        name: settings.restaurant_name,
        address: settings.address,
        gstin: settings.gstin,
        taxLabel: settings.tax_label
      }}
    >
      {canManage(staff.role) && !invoice.voided_at && (
        <InvoiceActions invoiceId={invoice.id} paidVia={invoice.paid_via} />
      )}
    </InvoiceView>
  );
}
