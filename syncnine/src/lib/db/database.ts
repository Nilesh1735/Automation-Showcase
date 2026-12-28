import { type Actor, type Answer, Engine, type Query, type Row, type Schema, type Sql } from "@/lib/db/engine";

/** Who asks: the server for its own work, or whoever holds a session (its SHA-256). */
export type Who = "server" | { session: string };
export type Reply = Omit<Answer, "changed">;

const server: Actor = { kind: "server" };
const pageRows = 500;

/** One database, wherever it runs: object.ts on Cloudflare, local.ts here. The same in SyncNine and its Console. */
export class Database {
  private engine: Engine | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly schema: Schema,
    private readonly onChange: (tables: string[]) => void = () => undefined
  ) {
    if (sql.all("select 1 as found from sqlite_schema where name = 'schema_steps'").length > 0) this.create();
  }

  /**
   * Makes the tables, or brings them up to date. Until it's called for the first time a database answers nothing and
   * keeps nothing, so a made-up name in an address can't start one.
   */
  create() {
    if (this.engine) return;
    const engine = new Engine(this.sql, this.schema);
    engine.migrate();
    this.engine = engine;
  }

  /** The session is looked up on every query, so what someone may do changes the moment their role does. */
  private actor(engine: Engine, who: Who): Actor {
    if (who === "server") return server;
    const { data } = engine.call("who_is", { session: who.session }, server);
    const person = data as { user_id: string; role: string } | null;
    return person ? { kind: "staff", userId: person.user_id, role: person.role } : { kind: "nobody" };
  }

  private answer(who: Who, work: (engine: Engine, actor: Actor) => Answer): Reply {
    const { engine } = this;
    if (!engine)
      return { data: null, count: null, error: { code: "no-database", message: "There's no database here." } };
    const { changed, ...reply } = work(engine, this.actor(engine, who));
    if (changed.length > 0) this.onChange(changed);
    return reply;
  }

  run(query: Query, who: Who): Reply {
    return this.answer(who, (engine, actor) => engine.run(query, actor));
  }

  call(name: string, args: Row, who: Who): Reply {
    return this.answer(who, (engine, actor) => engine.call(name, args, actor));
  }

  // Backups -----------------------------------------------------------------------------------------------------------

  /** A table's rows as they are kept, 500 at a time. Without a table: the names of the tables a backup holds. */
  page(table?: string, after = 0): { rows: Row[]; next: number | null } {
    if (!this.engine) return { rows: [], next: null };
    if (!table) {
      const kept = Object.entries(this.schema.tables).filter(([, { passing }]) => !passing);
      return { rows: kept.map(([name]) => ({ name })), next: null };
    }
    this.columns(table);
    const found = this.sql.all(`select rowid as "_row", * from "${table}" where rowid > ? order by rowid limit ?`, [
      after,
      pageRows
    ]);
    const next = found.length === pageRows ? Number(found.at(-1)?._row) : null;
    return { rows: found.map(({ _row, ...row }) => row), next };
  }

  private get restoring() {
    return this.sql.all("select 1 as found from sqlite_schema where name = 'restoring'").length > 0;
  }

  /**
   * Makes an empty database to put a backup into, or carries on with a restore that stopped halfway. Refuses when
   * there's already a database: a restore never overwrites one.
   */
  startRestore() {
    if (this.restoring) return;
    if (this.engine) throw new Error("There's already a database here. A backup only goes into an empty one.");
    this.create();
    this.sql.script("create table restoring (id integer primary key) strict;");
  }

  /** Puts one page of a backup's rows in, as they were kept. Tables go in the order `page()` names them. */
  putBack(table: string, rows: Row[]) {
    if (!this.restoring) throw new Error("Start the restore first.");
    const known = this.columns(table);
    this.sql.transaction(() => {
      for (const row of rows) {
        const names = Object.keys(row);
        const unknown = names.find((name) => !Object.hasOwn(known, name));
        if (unknown !== undefined) throw new Error(`${table} has no column ${unknown}.`);
        // A new database starts with a few rows of its own (settings, connections): the backup's replace them.
        this.sql.all(
          `insert or replace into "${table}" (${names.map((name) => `"${name}"`).join(", ")}) values (${names.map(() => "?").join(", ")}) returning 1 as saved`,
          names.map((name) => row[name])
        );
      }
    });
  }

  endRestore() {
    this.sql.script("drop table restoring;");
  }

  private columns(table: string) {
    const found = Object.hasOwn(this.schema.tables, table) ? this.schema.tables[table] : undefined;
    if (!found) throw new Error(`No table ${table}.`);
    return found.columns;
  }
}
