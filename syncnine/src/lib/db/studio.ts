import { z } from "zod";
import type { Row } from "@/lib/db/engine";

/**
 * What the backup tool (scripts/backup.mjs) asks of an app, with STUDIO_KEY. The same file in SyncNine and its
 * Console. The route that calls this has checked the key.
 */
type Remote = {
  page(table?: string, after?: number): Promise<{ rows: Row[]; next: number | null }>;
  startRestore(): Promise<void>;
  putBack(table: string, rows: Row[]): Promise<void>;
  endRestore(): Promise<void>;
  goBack(to: string): Promise<string>;
};
export type Backed = {
  /** The databases there are, and one by its name. */
  names(): Promise<string[]>;
  database(name: string): Promise<Remote>;
  /** After a restore: makes the database known again. */
  known(name: string): Promise<void>;
  files?: {
    /** One database's files, a page at a time, each with an address that works for an hour. */
    list(database: string, cursor?: string): Promise<{ files: StoredFile[]; next: string | null }>;
    /** Where one file can be put. */
    upload(database: string, path: string, about: { size: number; type: string }): Promise<string>;
  };
};
type StoredFile = { path: string; size: number; address: string };

export const maxStudioBytes = 8 * 1024 * 1024;

const database = z.string().regex(/^[a-z0-9]{1,40}$/);
const table = z.string().regex(/^[a-z_]{1,40}$/);
const value = z.union([z.string(), z.number(), z.null()]);
export const backupAsks = [
  z.object({ do: z.literal("list") }),
  z.object({ do: z.literal("page"), database, table: table.optional(), after: z.number().int().min(0).default(0) }),
  z.object({ do: z.literal("files"), database, cursor: z.string().max(2000).optional() }),
  z.object({ do: z.literal("start restore"), database }),
  z.object({ do: z.literal("put back"), database, table, rows: z.array(z.record(table, value)).max(500) }),
  z.object({
    do: z.literal("upload"),
    database,
    path: z.string().max(200),
    size: z.number().int().positive(),
    type: z.string().max(100)
  }),
  z.object({ do: z.literal("end restore"), database }),
  z.object({ do: z.literal("go back"), database, to: z.string().min(10).max(100) })
] as const;
type BackupAsk = z.infer<(typeof backupAsks)[number]>;

export async function answerBackup(ask: BackupAsk, app: Backed): Promise<object> {
  if (ask.do === "list") return { databases: await app.names() };
  const found = await app.database(ask.database);
  switch (ask.do) {
    case "page":
      return found.page(ask.table, ask.after);
    case "files":
      return app.files ? app.files.list(ask.database, ask.cursor) : { files: [], next: null };
    case "start restore":
      await found.startRestore();
      return { started: true };
    case "put back":
      await found.putBack(ask.table, ask.rows);
      return { saved: ask.rows.length };
    case "upload": {
      if (!app.files) throw new Error("This app keeps no files.");
      const { size, type } = ask;
      return { address: await app.files.upload(ask.database, ask.path, { size, type }) };
    }
    case "end restore":
      await app.known(ask.database);
      await found.endRestore();
      return { done: true };
    case "go back":
      return { undo: await found.goBack(ask.to) };
  }
}
