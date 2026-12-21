import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ChainSkeleton, ChainView } from "@/components/ChainView";
import { chainResults, chainViewOn } from "@/lib/chain";
import { chainPeriodFrom } from "@/lib/chain-report";
import { requireOwner } from "@/lib/staff";

export const metadata = { title: "Outlets" };

export default function ChainPage({ searchParams }: PageProps<"/admin/chain">) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Outlets</h1>
      <Suspense fallback={<ChainSkeleton />}>
        <Chain searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Chain({ searchParams }: { searchParams: PageProps<"/admin/chain">["searchParams"] }) {
  await requireOwner();
  if (!chainViewOn()) redirect("/admin/dashboard");
  const days = chainPeriodFrom((await searchParams).days);
  return <ChainView days={days} results={await chainResults(days)} base="/admin/chain" />;
}
