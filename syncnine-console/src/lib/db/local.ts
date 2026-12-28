import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Database } from "@/lib/db/database";
import type { Row, Schema } from "@/lib/db/engine";

/** The same SQLite, from Node: for tests and `next dev`. A copy on Cloudflare never loads this. */
export function localSql(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec("pragma foreign_keys = on; pragma journal_mode = wal;");
  return {
    all: (query: string, params: (string | number | null | Uint8Array)[] = []) =>
      db.prepare(query).all(...params) as Row[],
    script: (statements: string) => db.exec(statements),
    transaction<T>(run: () => T) {
      db.exec("begin immediate");
      try {
        const result = run();
        db.exec("commit");
        return result;
      } catch (error) {
        db.exec("rollback");
        throw error;
      }
    }
  };
}

/** Where `next dev` keeps its databases and files. */
export const localFolder = () => process.env.LOCAL_DATA || ".data";

// On globalThis, because `next dev` loads this file again after every change and for every page.
const key = Symbol.for("agentnine.localDatabases");
const holder = globalThis as typeof globalThis & { [key]?: Map<string, Database> };

export function localDatabase(name: string, schema: Schema): Database {
  holder[key] ??= new Map();
  let database = holder[key].get(name);
  if (!database) {
    const folder = localFolder();
    mkdirSync(folder, { recursive: true });
    database = new Database(localSql(join(folder, `${name}.sqlite`)), schema);
    holder[key].set(name, database);
  }
  return database;
}
