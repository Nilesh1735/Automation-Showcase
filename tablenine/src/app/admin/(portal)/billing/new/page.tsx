import { Suspense } from "react";
import { orderPlaces, staffMenu } from "@/lib/admin-data";
import { canManage } from "@/lib/roles";
import { requireFrontDesk } from "@/lib/staff";
import { StaffOrderForm } from "./StaffOrderForm";

type Search = Promise<Record<string, string | string[] | undefined>>;

export const metadata = { title: "New order" };

export default function NewOrderPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">New order</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-line" aria-hidden="true" />}>
        <NewOrder searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewOrder({ searchParams }: { searchParams: Search }) {
  const staff = await requireFrontDesk();
  const [query, menu, places] = await Promise.all([searchParams, staffMenu(), orderPlaces()]);
  const place = typeof query.place === "string" ? query.place : "";
  return (
    <StaffOrderForm
      menu={menu}
      places={places}
      initialPlace={places.some((item) => item.id === place) ? place : ""}
      canCustom={canManage(staff.role)}
    />
  );
}
