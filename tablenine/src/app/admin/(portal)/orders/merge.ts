type Row = { id: string; created_at: string };

/**
 * The board's list after fetching only the orders that changed: each changed id is replaced by its fetched row, or
 * dropped when it no longer exists (or isn't from today); the rest stay. Newest first, like the full list.
 */
export function mergeChanged<T extends Row>(list: T[], ids: string[], rows: T[], todayStart: string): T[] {
  const changed = new Set(ids);
  const since = Date.parse(todayStart);
  const fetched = rows.filter((row) => changed.has(row.id) && Date.parse(row.created_at) >= since);
  return [...list.filter((order) => !changed.has(order.id)), ...fetched].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}
