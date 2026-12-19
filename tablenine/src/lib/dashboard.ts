import { indiaDate } from "@/lib/billing";

/** Pure sums for the owner's dashboard. No network, no database. */

/** The India calendar dates of the n days ending on today ("2026-12-19"), oldest first. */
export function lastIndiaDays(today: string, n: number) {
  const start = Date.parse(`${today}T00:00:00.000Z`);
  return Array.from({ length: n }, (_, index) =>
    new Date(start - (n - 1 - index) * 86_400_000).toISOString().slice(0, 10)
  );
}

type BillRow = { created_at: string; total_paise: number; voided_at: string | null };

/** Bills and money taken on each of the given India days. Voided bills are left out. */
export function salesByDay(bills: BillRow[], days: string[]) {
  const totals = new Map(days.map((day) => [day, { day, total: 0, count: 0 }]));
  for (const bill of bills) {
    if (bill.voided_at) continue;
    const entry = totals.get(indiaDate(new Date(bill.created_at)));
    if (!entry) continue;
    entry.total += bill.total_paise;
    entry.count += 1;
  }
  return [...totals.values()];
}

type OrderRow = { status: string; order_items?: { name: string; quantity: number }[] | null };

/** The dishes ordered most, by quantity, from orders that weren't cancelled. */
export function topDishes(orders: OrderRow[], limit = 5) {
  const counts = new Map<string, number>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    for (const item of order.order_items ?? []) counts.set(item.name, (counts.get(item.name) ?? 0) + item.quantity);
  }
  return [...counts]
    .map(([name, quantity]) => ({ name, quantity }))
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** How many orders came in (cancelled left out) and how many are waiting at each kitchen stage. */
export function kitchenCounts(orders: OrderRow[]) {
  const counts = { orders: 0, placed: 0, preparing: 0, ready: 0 };
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    counts.orders += 1;
    if (order.status === "placed" || order.status === "preparing" || order.status === "ready")
      counts[order.status] += 1;
  }
  return counts;
}
