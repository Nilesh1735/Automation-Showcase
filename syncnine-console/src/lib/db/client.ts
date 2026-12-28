import { type Answer, type Filter, type Problem, parseLogic, type Query, type Row } from "@/lib/db/engine";

/** Carries a query to the workspace's database and brings back its answer. */
export type Transport = {
  run(query: Query): Promise<Omit<Answer, "changed">>;
  call(name: string, args: Row): Promise<Omit<Answer, "changed">>;
};

export type Result<T> = { data: T; count: number | null; error: null } | { data: null; count: null; error: Problem };

/** Nothing to give up on before this: a stuck database must not hold a page open. */
export const answerMs = 10_000;

/** The transport's answer, or an error when it fails or takes too long. A query never throws. */
async function ask<T>(work: Promise<Omit<Answer, "changed">>, limitMs = answerMs): Promise<Result<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The database didn't answer in time.")), limitMs);
  });
  try {
    const { data, count, error } = await Promise.race([work, late]);
    return error ? { data: null, count: null, error } : { data: data as T, count, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { data: null, count: null, error: { code: "", message } };
  } finally {
    clearTimeout(timer);
  }
}

// The columns a select names, so reading one it didn't ask for is a type error ------------------------------------------

type Space = " " | "\n" | "\t";
type Trim<S extends string> = S extends `${Space}${infer Rest}`
  ? Trim<Rest>
  : S extends `${infer Rest}${Space}`
    ? Trim<Rest>
    : S;
/** "a, b:c(d, e)" as "a" | "b:c(d, e)". */
type Parts<
  S extends string,
  Part extends string = "",
  Depth extends 0[] = [],
  Out extends string = never
> = S extends `${infer Char}${infer Rest}`
  ? Char extends "("
    ? Parts<Rest, `${Part}(`, [...Depth, 0], Out>
    : Char extends ")"
      ? Parts<Rest, `${Part})`, Depth extends [0, ...infer Less extends 0[]] ? Less : [], Out>
      : [Char, Depth] extends [",", []]
        ? Parts<Rest, "", [], Out | Trim<Part>>
        : Parts<Rest, `${Part}${Char}`, Depth, Out>
  : Out | Trim<Part>;
type NameOf<Part extends string> = Part extends "*"
  ? string
  : Part extends `${infer Head}(${string}`
    ? NameOf<Trim<Head>>
    : Part extends `${infer Alias}:${string}`
      ? Alias
      : Part extends `${infer Name}!${string}`
        ? Name
        : Part;
// biome-ignore lint/suspicious/noExplicitAny: which kind of value a column holds is schema.ts's to say.
type Shape<S extends string> = string extends S ? Row : { [Name in NameOf<Parts<S>>]: any };
type OneOf<T> = T extends (infer Item)[] ? Item : T;

type Operator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "is" | "in" | "like" | "ilike";

/** One query, built a step at a time and sent when awaited. */
export class QueryBuilder<T> implements PromiseLike<Result<T>> {
  constructor(
    private readonly transport: Transport,
    private readonly query: Query
  ) {}

  /** What to answer with; after a change, the changed rows. */
  select<const S extends string = "*">(
    columns?: S,
    options: { count?: "exact"; head?: boolean } = {}
  ): QueryBuilder<Shape<S>[]> {
    this.query.columns = columns ?? "*";
    if (options.count) this.query.count = true;
    if (options.head) this.query.head = true;
    return this as unknown as QueryBuilder<Shape<S>[]>;
  }

  private test(column: string, op: Operator, value: unknown, not = false) {
    this.query.filters.push({ column, op, value, not } satisfies Filter);
    return this;
  }
  eq(column: string, value: unknown) {
    return this.test(column, "eq", value);
  }
  neq(column: string, value: unknown) {
    return this.test(column, "neq", value);
  }
  gt(column: string, value: unknown) {
    return this.test(column, "gt", value);
  }
  gte(column: string, value: unknown) {
    return this.test(column, "gte", value);
  }
  lt(column: string, value: unknown) {
    return this.test(column, "lt", value);
  }
  lte(column: string, value: unknown) {
    return this.test(column, "lte", value);
  }
  is(column: string, value: boolean | null) {
    return this.test(column, "is", value);
  }
  in(column: string, values: readonly unknown[]) {
    return this.test(column, "in", [...values]);
  }
  like(column: string, pattern: string) {
    return this.test(column, "like", pattern);
  }
  ilike(column: string, pattern: string) {
    return this.test(column, "ilike", pattern);
  }
  not(column: string, op: Operator, value: unknown) {
    return this.test(column, op, value, true);
  }
  match(values: Row) {
    for (const [column, value] of Object.entries(values)) this.eq(column, value);
    return this;
  }
  or(text: string, options: { referencedTable?: string } = {}) {
    this.query.filters.push({ any: parseLogic(text), on: options.referencedTable });
    return this;
  }

  order(column: string, options: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    this.query.order.push({ column, ascending: options.ascending ?? true, nullsFirst: options.nullsFirst });
    return this;
  }
  limit(count: number) {
    this.query.limit = count;
    return this;
  }
  /** Both ends included. */
  range(from: number, to: number) {
    this.query.offset = from;
    this.query.limit = Math.max(0, to - from + 1);
    return this;
  }
  single(): QueryBuilder<OneOf<T>> {
    this.query.one = "one";
    return this as unknown as QueryBuilder<OneOf<T>>;
  }
  maybeSingle(): QueryBuilder<OneOf<T> | null> {
    this.query.one = "maybe";
    return this as unknown as QueryBuilder<OneOf<T> | null>;
  }

  // biome-ignore lint/suspicious/noThenProperty: a query is sent by awaiting it, like the client this replaces.
  then<A = Result<T>, B = never>(
    done?: ((value: Result<T>) => A | PromiseLike<A>) | null,
    failed?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): Promise<A | B> {
    return ask<T>(this.transport.run(this.query)).then(done, failed);
  }
}

type Returned = { count?: "exact"; head?: boolean };
/**
 * Written out rather than left to be worked out: TypeScript ran out of memory copying the worked-out type into its
 * saved state for the next check.
 */
export interface DatabaseClient {
  from(table: string): {
    select<const S extends string = "*">(columns?: S, options?: Returned): QueryBuilder<Shape<S>[]>;
    insert(values: Row | Row[]): QueryBuilder<null>;
    update(values: Row, options?: { count?: "exact" }): QueryBuilder<null>;
    upsert(values: Row | Row[], options?: { onConflict?: string; ignoreDuplicates?: boolean }): QueryBuilder<null>;
    delete(): QueryBuilder<null>;
  };
  /** Runs one of the database's own functions. `limitMs` gives up sooner than the usual ten seconds. */
  // biome-ignore lint/suspicious/noExplicitAny: each function answers with its own shape, which its caller checks.
  rpc(name: string, args?: Row, limitMs?: number): Promise<Result<any>>;
}

export function databaseClient(transport: Transport): DatabaseClient {
  return {
    from(table) {
      const start = <T>(query: Partial<Query> & { action: Query["action"] }) =>
        new QueryBuilder<T>(transport, { table, filters: [], order: [], ...query });
      return {
        select: (columns, options) => start<Row[]>({ action: "select" }).select(columns, options),
        insert: (values) => start({ action: "insert", values }),
        update: (values, options = {}) => start({ action: "update", values, count: Boolean(options.count) }),
        upsert: (values, options = {}) => start({ action: "upsert", values, ...options }),
        delete: () => start({ action: "delete" })
      };
    },
    rpc: (name, args = {}, limitMs = answerMs) => ask(transport.call(name, args), limitMs)
  };
}
