type Answer<T> = { data: T[] | null; error: { message: string } | null };

/**
 * Stops a page whose database queries went unanswered, so the error page offers another try. Without this an empty
 * answer would read "No chats yet".
 */
export function mustAnswer(...answers: ({ error?: { message: string } | null } | null | undefined)[]) {
  for (const answer of answers) {
    if (answer?.error) throw new Error(`The database didn't answer (${answer.error.message}).`);
  }
}

/** Supabase answers at most this many rows at a time. */
export const mostRows = 1000;

/** Every row of a long list, read a page at a time. null when a page couldn't be read: half a list looks whole. */
export async function allRows<T>(read: (from: number, to: number) => PromiseLike<Answer<T>>, maxPages: number) {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const { data, error } = await read(page * mostRows, (page + 1) * mostRows - 1);
    if (error) return null;
    rows.push(...(data ?? []));
    if ((data ?? []).length < mostRows) break;
  }
  return rows;
}

/** How many steps of a list to show, from a "Show more" link's search param: 1 to `most`. */
export function listSteps(value: string, most: number) {
  const steps = Number(value);
  return Number.isInteger(steps) && steps >= 1 ? Math.min(steps, most) : 1;
}
