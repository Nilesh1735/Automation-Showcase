import { Star } from "lucide-react";
import { Suspense } from "react";
import { orderLabel } from "@/lib/core";
import { requireManager } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

const LIMIT = 200;

const when = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata"
  });

type Row = {
  order_id: string;
  rating: number;
  comment: string;
  created_at: string;
  orders: { number: number; table_label: string; guest_name: string } | null;
};

export default function FeedbackPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Feedback</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl bg-white" aria-hidden />}>
        <FeedbackList />
      </Suspense>
    </div>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="flex gap-0.5 text-amber-500">
      <span className="sr-only">{`${rating} of 5 stars`}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`size-4 ${n <= rating ? "fill-current" : ""}`} aria-hidden />
      ))}
    </span>
  );
}

async function FeedbackList() {
  await requireManager();
  const supabase = await staffClient();
  const { data, error } = await supabase
    .from("order_feedback")
    .select("order_id, rating, comment, created_at, orders(number, table_label, guest_name)")
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  const rows = (data ?? []) as unknown as Row[];

  if (error)
    return (
      <p className="rounded-xl border border-line bg-white p-3 text-sm text-nonveg" role="alert">
        Feedback didn't load. Refresh the page to try again.
      </p>
    );
  if (rows.length === 0)
    return (
      <p className="card p-5 text-sm text-muted">
        No ratings yet. Guests can rate their order on their order page once it's complete.
      </p>
    );

  const average = rows.reduce((sum, row) => sum + row.rating, 0) / rows.length;
  const low = rows.filter((row) => row.rating <= 2).length;

  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <dt className="text-sm text-muted">
            Average of the last {rows.length} {rows.length === 1 ? "rating" : "ratings"}
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{average.toFixed(1)} / 5</dd>
        </div>
        <div className="card p-4">
          <dt className="text-sm text-muted">1 or 2 stars</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{low}</dd>
        </div>
      </dl>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.order_id} className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Stars rating={row.rating} />
              <span className="text-xs text-muted">{when(row.created_at)}</span>
            </div>
            {row.comment ? (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{row.comment}</p>
            ) : (
              <p className="mt-2 text-sm text-muted">No comment</p>
            )}
            {row.orders && (
              <p className="mt-2 text-xs text-muted">
                Order {orderLabel(row.orders.number)}, {row.orders.table_label}
                {row.orders.guest_name ? `, ${row.orders.guest_name}` : ""}
              </p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
