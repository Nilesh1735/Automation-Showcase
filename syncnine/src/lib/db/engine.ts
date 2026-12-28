/**
 * Runs the app's queries on SQLite: inside a workspace's Durable Object on Cloudflare, or in memory for tests. It
 * checks who is asking before every read and write, so a page can't reach what its visitor may not see. This file and
 * client.ts are the same in SyncNine and its Console; each app has its own schema.ts.
 */
export type Value = string | number | null;
// biome-ignore lint/suspicious/noExplicitAny: a row's columns depend on the query, as with any untyped database client.
export type Row = Record<string, any>;

export interface Sql {
  /** One statement, with its rows. */
  all(query: string, params?: Value[]): Row[];
  /** Several statements without values, for the schema. */
  script(statements: string): void;
  /** All of `run` or, if it throws, none of it. */
  transaction<T>(run: () => T): T;
}

type BaseKind = "text" | "id" | "number" | "boolean" | "json" | "time" | "date";
/** What a column holds. A "?" means it can be empty. */
export type Kind = BaseKind | `${BaseKind}?`;

export type Table = {
  key: string;
  columns: Record<string, Kind>;
  /** Columns that get a fresh id when none is given. */
  newIds?: string[];
  /** Keeps updated_at current. */
  touch?: boolean;
  /** Patterns a value must match, which SQLite can't check itself. */
  patterns?: Record<string, RegExp>;
  /** Rows that only matter for a while, such as sessions: a backup leaves them out. */
  passing?: boolean;
};

export type Level = "staff" | "admin" | "owner";
export type Actor = { kind: "server" } | { kind: "staff"; userId: string; role: string } | { kind: "nobody" };

/** What signed-in staff may do with a table. What isn't listed is for the server only. */
export type Access = {
  read?: Level;
  insert?: { level: Level; columns?: string[]; allow?: (row: Row, userId: string) => boolean };
  update?: { level: Level; columns?: string[] };
  remove?: Level;
};

export type Context = { engine: Engine; actor: Actor; now: Date };
export type Hooks = {
  /** Answers the values to save, from the ones asked for. */
  beforeInsert?: (values: Row, context: Context) => Row;
  beforeUpdate?: (patch: Row, old: Row, context: Context) => Row;
  beforeDelete?: (old: Row, context: Context) => void;
  after?: (change: { old: Row | null; now: Row | null }, context: Context) => void;
};
export type DbFunction = { access: "server" | Level; run: (args: Row, context: Context) => unknown };

export type Schema = {
  /** Applied in order, each once. Never change one that is live: add another. */
  migrations: string[];
  tables: Record<string, Table>;
  /** from.column points at `to`'s key. */
  relations: { from: string; column: string; to: string }[];
  access: Record<string, Access>;
  hooks: Record<string, Hooks>;
  functions: Record<string, DbFunction>;
  /** Tables whose changes open screens hear about. */
  live: string[];
};

type Operator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "is" | "in" | "like" | "ilike";
export type Filter =
  | { column: string; op: Operator; value: unknown; not?: boolean }
  /** `on` puts the test on a linked table. */
  | { any: Filter[]; not?: boolean; on?: string }
  | { all: Filter[]; not?: boolean };

export type Query = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  /** What to answer with. A change without it answers with no rows. */
  columns?: string;
  filters: Filter[];
  order: { column: string; ascending: boolean; nullsFirst?: boolean }[];
  limit?: number;
  offset?: number;
  count?: boolean;
  head?: boolean;
  one?: "one" | "maybe";
  values?: Row | Row[];
  onConflict?: string;
  ignoreDuplicates?: boolean;
};

export type Problem = { message: string; code: string };
export type Answer = { data: unknown; count: number | null; error: Problem | null; changed: string[] };

/** The codes the app looks for: 23505 is a duplicate, 23503 a missing link, 42501 not allowed, as in Postgres. */
export class DbError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

/** A list without a limit stops here, so one query can't fill the Worker's memory. */
const mostRows = 5000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const server: Actor = { kind: "server" };
const quote = (name: string) => `"${name}"`;
const base = (kind: Kind) => kind.replace("?", "") as BaseKind;
const ranks: Record<string, number> = { staff: 1, agent: 1, admin: 2, owner: 3 };

function allowed(actor: Actor, level: Level) {
  if (actor.kind === "server") return true;
  return actor.kind === "staff" && (ranks[actor.role] ?? 0) >= (ranks[level] ?? 9);
}

export function problemOf(error: unknown): Problem {
  if (error instanceof DbError) return { code: error.code, message: error.message };
  const message = error instanceof Error ? error.message : String(error);
  const code = /UNIQUE constraint failed/.test(message)
    ? "23505"
    : /FOREIGN KEY constraint failed/.test(message)
      ? "23503"
      : /NOT NULL constraint failed/.test(message)
        ? "23502"
        : /CHECK constraint failed|cannot store/.test(message)
          ? "23514"
          : "XX000";
  return { code, message };
}

/** Splits at commas that aren't inside brackets. */
export function splitTop(text: string) {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

type Wanted =
  | { kind: "all" }
  | { kind: "column"; name: string; as: string }
  | { kind: "linked"; name: string; as: string; inner: boolean; wanted: Wanted[] };

export function parseSelect(text: string): Wanted[] {
  return splitTop(text.replace(/\s+/g, " ")).map((part) => {
    if (part === "*") return { kind: "all" };
    const linked = /^(?:([a-z_]+):)?([a-z_]+)(!inner)?\s*\((.*)\)$/.exec(part);
    if (linked) {
      const [, as, name = "", inner, inside = ""] = linked;
      return { kind: "linked", name, as: as ?? name, inner: Boolean(inner), wanted: parseSelect(inside) };
    }
    const column = /^(?:([a-z_]+):)?([a-z_]+)$/.exec(part);
    if (!column) throw new DbError("PGRST100", `Can't read "${part}" in a select.`);
    return { kind: "column", name: column[2] ?? "", as: column[1] ?? column[2] ?? "" };
  });
}

/** Reads the text of .or(): "a.eq.1,and(b.is.null,c.lte.2)". */
export function parseLogic(text: string): Filter[] {
  return splitTop(text).map((part) => {
    const group = /^(not\.)?(and|or)\(([\s\S]*)\)$/.exec(part);
    if (group) {
      const inside = parseLogic(group[3] ?? "");
      const not = Boolean(group[1]);
      return group[2] === "or" ? { any: inside, not } : { all: inside, not };
    }
    const test = /^([a-z_]+)\.(not\.)?(eq|neq|gte|gt|lte|lt|is|ilike|like|in)\.([\s\S]*)$/.exec(part);
    if (!test) throw new DbError("PGRST100", `Can't read "${part}" in a filter.`);
    const [, column = "", not, op, raw = ""] = test;
    const value = op === "is" ? ({ null: null, true: true, false: false }[raw] ?? null) : raw;
    return {
      column,
      op: op as Operator,
      value: op === "in" ? splitTop(raw.replace(/^\(|\)$/g, "")) : value,
      not: Boolean(not)
    };
  });
}

export class Engine {
  private changed = new Set<string>();

  constructor(
    readonly sql: Sql,
    readonly schema: Schema,
    private readonly clock: () => Date = () => new Date()
  ) {}

  /** Brings the database up to date. Safe to call every time it opens. */
  migrate() {
    this.sql.script("create table if not exists schema_steps (step integer primary key) strict;");
    const done = Number(this.sql.all("select coalesce(max(step), 0) as step from schema_steps")[0]?.step ?? 0);
    for (const [index, script] of this.schema.migrations.entries()) {
      if (index < done) continue;
      this.sql.transaction(() => {
        this.sql.script(script);
        this.sql.all("insert into schema_steps (step) values (?)", [index + 1]);
      });
    }
  }

  run(query: Query, actor: Actor): Answer {
    return this.answer(() => this.perform(query, actor));
  }

  call(name: string, args: Row, actor: Actor): Answer {
    return this.answer(() => {
      const wanted = this.schema.functions[name];
      if (!wanted) throw new DbError("PGRST202", `No function ${name}.`);
      if (wanted.access === "server" ? actor.kind !== "server" : !allowed(actor, wanted.access))
        throw new DbError("42501", `permission denied for function ${name}`);
      return { data: wanted.run(args, this.context(actor)) ?? null, count: null };
    });
  }

  private answer(work: () => { data: unknown; count: number | null }): Answer {
    this.changed.clear();
    try {
      const { data, count } = this.sql.transaction(work);
      return { data, count, error: null, changed: [...this.changed] };
    } catch (error) {
      return { data: null, count: null, error: problemOf(error), changed: [] };
    }
  }

  context(actor: Actor): Context {
    return { engine: this, actor, now: this.clock() };
  }

  // For the schema's own functions and hooks ------------------------------------------------------------------------

  /** Rows matching plain SQL, with each column as the app sees it. */
  find(table: string, where = "1", params: Value[] = [], rest = ""): Row[] {
    return this.sql
      .all(`select * from ${quote(table)} where ${where} ${rest}`, params)
      .map((row) => this.read(table, row));
  }

  insert(
    table: string,
    values: Row,
    actor: Actor = server,
    conflict?: { columns: string[]; ignore: boolean }
  ): Row | null {
    const definition = this.table(table);
    const context = this.context(actor);
    const hooks = this.schema.hooks[table];
    const row = { ...(hooks?.beforeInsert?.(values, context) ?? values) };
    for (const name of definition.newIds ?? []) row[name] ??= crypto.randomUUID();
    const names = Object.keys(row).filter((name) => row[name] !== undefined);
    const params = names.map((name) => this.write(table, name, row[name]));
    let text = `insert into ${quote(table)} `;
    text += names.length
      ? `(${names.map(quote).join(", ")}) values (${names.map(() => "?").join(", ")})`
      : "default values";
    if (conflict) {
      for (const name of conflict.columns) this.kind(table, name);
      // An existing row keeps its own id, and gets only what was given.
      const set = Object.keys(values)
        .filter((name) => values[name] !== undefined && !conflict.columns.includes(name))
        .map((name) => `${quote(name)} = excluded.${quote(name)}`);
      if (definition.touch) set.push(`"updated_at" = '${context.now.toISOString()}'`);
      text += ` on conflict (${conflict.columns.map(quote).join(", ")}) do `;
      text += conflict.ignore || set.length === 0 ? "nothing" : `update set ${set.join(", ")}`;
    }
    const saved = this.sql.all(`${text} returning *`, params)[0];
    if (!saved) return null;
    const now = this.read(table, saved);
    this.noteChange(table);
    hooks?.after?.({ old: null, now }, context);
    return now;
  }

  update(table: string, patch: Row, where: string, params: Value[] = [], actor: Actor = server): Row[] {
    const definition = this.table(table);
    const context = this.context(actor);
    const hooks = this.schema.hooks[table];
    const save = (values: Row, test: string, testParams: Value[]) => {
      const row: Row = definition.touch ? { ...values, updated_at: context.now.toISOString() } : values;
      const names = Object.keys(row).filter((name) => row[name] !== undefined);
      if (names.length === 0) return this.sql.all(`select * from ${quote(table)} where ${test}`, testParams);
      const set = names.map((name) => `${quote(name)} = ?`).join(", ");
      return this.sql.all(`update ${quote(table)} set ${set} where ${test} returning *`, [
        ...names.map((name) => this.write(table, name, row[name])),
        ...testParams
      ]);
    };
    if (!hooks) {
      const rows = save(patch, where, params).map((row) => this.read(table, row));
      if (rows.length > 0) this.noteChange(table);
      return rows;
    }
    const key = definition.key;
    return this.find(table, where, params).map((old) => {
      const values = hooks.beforeUpdate?.(patch, old, context) ?? patch;
      const saved = save(values, `${quote(key)} = ?`, [this.write(table, key, old[key])])[0];
      const now = this.read(table, saved ?? {});
      this.noteChange(table);
      hooks.after?.({ old, now }, context);
      return now;
    });
  }

  remove(table: string, where: string, params: Value[] = [], actor: Actor = server): Row[] {
    const context = this.context(actor);
    const hooks = this.schema.hooks[table];
    if (hooks?.beforeDelete) for (const old of this.find(table, where, params)) hooks.beforeDelete(old, context);
    const rows = this.sql
      .all(`delete from ${quote(table)} where ${where} returning *`, params)
      .map((row) => this.read(table, row));
    if (rows.length > 0) this.noteChange(table);
    for (const old of rows) hooks?.after?.({ old, now: null }, context);
    return rows;
  }

  private noteChange(table: string) {
    if (this.schema.live.includes(table)) this.changed.add(table);
  }

  // Values ------------------------------------------------------------------------------------------------------------

  private table(name: string): Table {
    const table = Object.hasOwn(this.schema.tables, name) ? this.schema.tables[name] : undefined;
    if (!table) throw new DbError("PGRST205", `Could not find the table '${name}'.`);
    return table;
  }

  private kind(table: string, column: string): Kind {
    const { columns } = this.table(table);
    const kind = Object.hasOwn(columns, column) ? columns[column] : undefined;
    if (!kind) throw new DbError("42703", `column ${table}.${column} does not exist`);
    return kind;
  }

  /** A value as SQLite keeps it. Every value goes in as a parameter, never as part of the query's text. */
  private write(table: string, column: string, value: unknown): Value {
    const kind = base(this.kind(table, column));
    if (value === null || value === undefined) return null;
    const wrong = () => new DbError("22P02", `${table}.${column} can't be ${JSON.stringify(value)?.slice(0, 80)}`);
    if (kind === "boolean") {
      if (value === true || value === "true") return 1;
      if (value === false || value === "false") return 0;
      throw wrong();
    }
    if (kind === "json") return JSON.stringify(value);
    if (kind === "number") {
      const number = typeof value === "number" ? value : Number(String(value).trim() || Number.NaN);
      if (!Number.isFinite(number)) throw wrong();
      return number;
    }
    if (kind === "time") {
      const at = value instanceof Date ? value : new Date(String(value));
      if (Number.isNaN(at.getTime())) throw wrong();
      return at.toISOString();
    }
    const text = String(value);
    if (kind === "date" && !(/^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)))) throw wrong();
    if (kind === "id") {
      if (!uuid.test(text)) throw wrong();
      return text.toLowerCase();
    }
    const pattern = this.table(table).patterns?.[column];
    if (pattern && !pattern.test(text)) throw new DbError("23514", `CHECK constraint failed: ${table}.${column}`);
    return text;
  }

  /** A filter's value isn't held to the column's pattern: looking for a wrong one just finds nothing. */
  private compare(table: string, column: string, value: unknown): Value {
    const kind = base(this.kind(table, column));
    return kind === "text" ? String(value) : this.write(table, column, value);
  }

  private read(table: string, row: Row): Row {
    const { columns } = this.table(table);
    const out: Row = {};
    for (const [name, value] of Object.entries(row)) {
      const kind = columns[name];
      if (value === null || !kind) out[name] = value;
      else if (base(kind) === "boolean") out[name] = value === 1;
      else if (base(kind) === "json") out[name] = JSON.parse(String(value));
      else out[name] = value;
    }
    return out;
  }

  // Filters -----------------------------------------------------------------------------------------------------------

  private where(table: string, filters: Filter[], params: Value[]): string {
    return filters.length ? filters.map((filter) => this.test(table, filter, params)).join(" and ") : "1";
  }

  private test(table: string, filter: Filter, params: Value[]): string {
    const text = this.plainTest(table, filter, params);
    return filter.not ? `not (${text})` : text;
  }

  private plainTest(table: string, filter: Filter, params: Value[]): string {
    if ("all" in filter) return `(${filter.all.map((item) => this.test(table, item, params)).join(" and ") || "1"})`;
    if ("any" in filter) {
      const { on } = filter;
      if (!on) return `(${filter.any.map((item) => this.test(table, item, params)).join(" or ") || "0"})`;
      const link = this.link(table, on);
      if (!link.single) throw new DbError("PGRST108", `Can't filter ${table} by ${on}.`);
      const inside = filter.any.map((item) => this.test(link.table, item, params)).join(" or ") || "0";
      const target = quote(link.table);
      return `exists (select 1 from ${target} where ${target}.${quote(link.theirs)} = ${quote(table)}.${quote(link.ours)} and (${inside}))`;
    }
    const { column, op, value } = filter;
    const kind = this.kind(table, column);
    const name = `${quote(table)}.${quote(column)}`;
    if (op === "is") {
      if (value === null) return `${name} is null`;
      if (base(kind) === "boolean" && typeof value === "boolean") return `${name} is ${value ? 1 : 0}`;
      throw new DbError("22P02", `${table}.${column} can't be tested with is ${value}`);
    }
    if (op === "in") {
      if (!Array.isArray(value)) throw new DbError("22P02", "in() needs a list.");
      // One parameter whatever the list's length: SQLite here takes at most 100.
      params.push(JSON.stringify(value.map((item) => this.compare(table, column, item))));
      return `${name} in (select value from json_each(?))`;
    }
    if (op === "like" || op === "ilike") return this.pattern(name, op, String(value), params);
    if (value === null || value === undefined) throw new DbError("22P02", `${column} was compared with nothing.`);
    params.push(this.compare(table, column, value));
    return `${name} ${{ eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[op]} ?`;
  }

  /** "%text%", "text%" or "text", with "_" as itself. Not LIKE, whose patterns Cloudflare stops at 50 bytes. */
  private pattern(name: string, op: "like" | "ilike", value: string, params: Value[]) {
    const [, start, body = "", end] = /^(%?)([\s\S]*?)((?<!\\)%)?$/.exec(value) ?? [];
    if (/(?<!\\)%/.test(body)) throw new DbError("PGRST100", "That search pattern isn't supported.");
    const plain = body.replace(/\\([\\%_])/g, "$1");
    const fold = (text: string) => (op === "ilike" ? `lower(${text})` : text);
    params.push(plain);
    if (start && end) return `instr(${fold(name)}, ${fold("?")}) > 0`;
    if (end) {
      params.push(plain);
      return `substr(${fold(name)}, 1, length(?)) = ${fold("?")}`;
    }
    if (start) throw new DbError("PGRST100", "That search pattern isn't supported.");
    return `${fold(name)} = ${fold("?")}`;
  }

  // Queries -----------------------------------------------------------------------------------------------------------

  /** How `name` (a table, or a column pointing at one) is linked to `table`. */
  private link(table: string, name: string) {
    const to = this.schema.relations.find((item) => item.from === table && (item.to === name || item.column === name));
    if (to) return { single: true, table: to.to, ours: to.column, theirs: this.table(to.to).key };
    const from = this.schema.relations.find((item) => item.from === name && item.to === table);
    if (from) return { single: false, table: name, ours: this.table(table).key, theirs: from.column };
    throw new DbError("PGRST200", `Could not find a link between ${table} and ${name}.`);
  }

  /** Whether the actor reads the table's rows. Throws when the table isn't for staff at all. */
  private readable(table: string, actor: Actor) {
    if (actor.kind === "server") return true;
    const level = this.schema.access[table]?.read;
    if (!level || actor.kind === "nobody") throw new DbError("42501", `permission denied for table ${table}`);
    return allowed(actor, level);
  }

  /** Turns saved rows into what the select asked for, with linked rows inside. */
  private shape(table: string, rows: Row[], wanted: Wanted[], actor: Actor): Row[] {
    const out: Row[] = rows.map(() => ({}));
    for (const item of wanted) {
      if (item.kind === "all") {
        for (const [index, row] of rows.entries()) Object.assign(out[index] as Row, row);
        continue;
      }
      if (item.kind === "column") {
        this.kind(table, item.name);
        for (const [index, row] of rows.entries()) (out[index] as Row)[item.as] = row[item.name];
        continue;
      }
      const link = this.link(table, item.name);
      const keys = JSON.stringify([...new Set(rows.map((row) => row[link.ours]).filter((key) => key !== null))]);
      const theirs = quote(link.theirs);
      const inKeys = `${theirs} in (select value from json_each(?))`;
      const mayRead = this.readable(link.table, actor);
      const [only] = item.wanted;
      if (!link.single && item.wanted.length === 1 && only?.kind === "column" && only.name === "count") {
        const counts = new Map(
          mayRead
            ? this.sql
                .all(`select ${theirs} as k, count(*) as n from ${quote(link.table)} where ${inKeys} group by 1`, [
                  keys
                ])
                .map((row) => [row.k, row.n])
            : []
        );
        for (const [index, row] of rows.entries())
          (out[index] as Row)[item.as] = [{ count: counts.get(row[link.ours]) ?? 0 }];
        continue;
      }
      const found = mayRead ? this.find(link.table, inKeys, [keys]) : [];
      const shaped = this.shape(link.table, found, item.wanted, actor);
      const byKey = new Map<unknown, Row[]>();
      for (const [index, row] of found.entries()) {
        const list = byKey.get(row[link.theirs]) ?? [];
        list.push(shaped[index] as Row);
        byKey.set(row[link.theirs], list);
      }
      for (const [index, row] of rows.entries()) {
        const list = byKey.get(row[link.ours]) ?? [];
        (out[index] as Row)[item.as] = link.single ? (list[0] ?? null) : list;
      }
    }
    return out;
  }

  private perform(query: Query, actor: Actor): { data: unknown; count: number | null } {
    const { table } = query;
    this.table(table);
    const wanted = query.columns === undefined ? null : parseSelect(query.columns);
    if (query.action === "select") return this.select(query, wanted ?? [{ kind: "all" }], actor);
    const rows = this.change(query, actor);
    const count = query.count ? rows.length : null;
    if (!wanted || !this.readable(table, actor)) return { data: null, count };
    return { data: this.pick(this.shape(table, rows, wanted, actor), query.one), count };
  }

  private pick(rows: Row[], one: Query["one"]) {
    if (!one) return rows;
    if (rows.length > 1 || (one === "one" && rows.length === 0))
      throw new DbError("PGRST116", `Expected one row, found ${rows.length}.`);
    return rows[0] ?? null;
  }

  private select(query: Query, wanted: Wanted[], actor: Actor) {
    const { table } = query;
    if (!this.readable(table, actor))
      return { data: query.head ? null : this.pick([], query.one), count: query.count ? 0 : null };
    const params: Value[] = [];
    let where = this.where(table, query.filters, params);
    for (const item of wanted) {
      if (item.kind !== "linked" || !item.inner) continue;
      const link = this.link(table, item.name);
      const target = quote(link.table);
      where += ` and exists (select 1 from ${target} where ${target}.${quote(link.theirs)} = ${quote(table)}.${quote(link.ours)})`;
    }
    const count = query.count
      ? Number(this.sql.all(`select count(*) as n from ${quote(table)} where ${where}`, params)[0]?.n ?? 0)
      : null;
    if (query.head) return { data: null, count };
    const order = query.order.map(({ column, ascending, nullsFirst }) => {
      const kind = this.kind(table, column);
      const text = `${quote(table)}.${quote(column)}${base(kind) === "text" ? " collate nocase" : ""} ${ascending ? "asc" : "desc"}`;
      // Empty values sort last going up and first going down, unless the query says otherwise.
      return kind.endsWith("?") ? `${text} nulls ${(nullsFirst ?? !ascending) ? "first" : "last"}` : text;
    });
    const rest = `${order.length ? `order by ${order.join(", ")}` : ""} limit ${whole(query.limit ?? mostRows)} offset ${whole(query.offset ?? 0)}`;
    const rows = this.find(table, where, params, rest);
    return { data: this.pick(this.shape(table, rows, wanted, actor), query.one), count };
  }

  private change(query: Query, actor: Actor): Row[] {
    const { table, action } = query;
    const access = this.schema.access[table] ?? {};
    const refused = () => new DbError("42501", `permission denied for table ${table}`);
    const staff = actor.kind === "staff" ? actor : null;
    if (actor.kind === "nobody") throw refused();
    const lists = (columns: string[] | undefined, row: Row) =>
      !columns || Object.keys(row).every((name) => columns.includes(name));

    if (action === "insert" || action === "upsert") {
      const rows = (Array.isArray(query.values) ? query.values : [query.values ?? {}]) as Row[];
      if (staff) {
        const rule = access.insert;
        // Staff only ever add rows here: replacing one through an upsert is the server's.
        if (!rule || action === "upsert" || !allowed(actor, rule.level)) throw refused();
        for (const row of rows)
          if (!lists(rule.columns, row) || rule.allow?.(row, staff.userId) === false) throw refused();
      }
      const conflict =
        action === "upsert"
          ? {
              columns: (query.onConflict ?? this.table(table).key).split(",").map((name) => name.trim()),
              ignore: Boolean(query.ignoreDuplicates)
            }
          : undefined;
      return rows.map((row) => this.insert(table, row, actor, conflict)).filter((row): row is Row => row !== null);
    }

    const params: Value[] = [];
    const where = this.where(table, query.filters, params);
    if (action === "update") {
      const patch = (query.values ?? {}) as Row;
      if (staff) {
        if (!access.update || !lists(access.update.columns, patch)) throw refused();
        if (!allowed(actor, access.update.level)) return [];
      }
      return this.update(table, patch, where, params, actor);
    }
    if (query.filters.length === 0) throw new DbError("21000", "DELETE requires a filter.");
    if (staff) {
      if (!access.remove) throw refused();
      if (!allowed(actor, access.remove)) return [];
    }
    return this.remove(table, where, params, actor);
  }
}

function whole(value: number) {
  if (!Number.isInteger(value) || value < 0) throw new DbError("22P02", "A limit must be a whole number.");
  return value;
}
