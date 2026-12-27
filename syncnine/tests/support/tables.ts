/**
 * A tiny in-memory stand-in for the Supabase client: enough of its query builder for the scheduler's own queries.
 * Set `down` to a table's name to make its queries answer with an error, as when the database can't be reached.
 */
export type Row = Record<string, unknown>;

export function memoryDatabase() {
  const tables: Record<string, Row[]> = {};
  const state = { tables, down: new Set<string>() };

  const from = (table: string) => {
    tables[table] ??= [];
    const tests: ((row: Row) => boolean)[] = [];
    const orders: string[] = [];
    let limit = Number.POSITIVE_INFINITY;
    let change: Row | null = null;
    let added: Row[] | null = null;
    let single = false;
    const compare = (a: unknown, b: unknown) => (a === b ? 0 : (a as number) < (b as number) ? -1 : 1);
    const answer = () => {
      if (state.down.has(table)) return { data: null, count: null, error: { message: "timed out" } };
      if (added) {
        tables[table]?.push(...added);
        return { data: added, count: added.length, error: null };
      }
      let rows = (tables[table] ?? []).filter((row) => tests.every((test) => test(row)));
      rows = [...rows].sort((a, b) => {
        for (const name of orders) {
          const result = compare(a[name], b[name]);
          if (result !== 0) return result;
        }
        return 0;
      });
      rows = rows.slice(0, limit);
      if (change) for (const row of rows) Object.assign(row, change);
      const data = rows.map((row) => ({ ...row }));
      return { data: single ? (data[0] ?? null) : data, count: rows.length, error: null };
    };
    const query = {
      select: () => query,
      insert: (value: Row | Row[]) => {
        added = Array.isArray(value) ? value : [value];
        return query;
      },
      update: (value: Row) => {
        change = value;
        return query;
      },
      eq: (name: string, value: unknown) => {
        tests.push((row) => row[name] === value);
        return query;
      },
      in: (name: string, values: unknown[]) => {
        tests.push((row) => values.includes(row[name]));
        return query;
      },
      lte: (name: string, value: string) => {
        tests.push((row) => row[name] !== null && String(row[name]) <= value);
        return query;
      },
      /** Only the form the scheduler uses for holds: "<column>.is.null,<column>.lte.<time>". */
      or: (text: string) => {
        const found = /^(\w+)\.is\.null,\1\.lte\.(.+)$/.exec(text);
        if (!found) throw new Error(`memoryDatabase can't read or(${text})`);
        const [, name = "", value = ""] = found;
        tests.push((row) => row[name] == null || String(row[name]) <= value);
        return query;
      },
      order: (name: string) => {
        orders.push(name);
        return query;
      },
      limit: (count: number) => {
        limit = count;
        return query;
      },
      retry: () => query,
      abortSignal: () => query,
      maybeSingle: () => {
        single = true;
        return query;
      },
      // biome-ignore lint/suspicious/noThenProperty: the Supabase client's queries are awaited, so this is too.
      then: (resolve: (value: ReturnType<typeof answer>) => void) => resolve(answer())
    };
    return query;
  };
  return { state, client: { from, rpc: async () => ({ data: null, error: null }) } };
}
