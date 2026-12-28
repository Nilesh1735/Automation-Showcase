import type { FileStore, Range, StoredFile } from "@/lib/files";

/** The part of SQLite a FileBox needs. Cloudflare and Node both offer it. */
export type FileSql = {
  // biome-ignore lint/suspicious/noExplicitAny: rows come as they are, like the ones in db/engine.ts.
  all(query: string, params?: (string | number | Uint8Array)[]): Record<string, any>[];
  script(statements: string): void;
  transaction<T>(run: () => T): T;
};

/** Saved files are cut at this size, so it can never change. Under every limit on a row, and little to hold at once. */
export const partBytes = 1024 * 1024;

const tables = `
create table if not exists files (
  name text primary key,
  type text not null,
  size integer not null,
  upload integer not null unique
) strict;
-- Uploads under way. One that's still here when the box opens stopped halfway.
create table if not exists uploads (id integer primary key autoincrement) strict;
create table if not exists parts (
  upload integer not null,
  number integer not null,
  bytes blob not null,
  primary key (upload, number)
) strict;
`;

/** One business's files, cut into parts and kept in a SQLite database of their own. */
export class FileBox implements FileStore {
  constructor(private readonly sql: FileSql) {
    sql.script(tables);
    for (const { id } of sql.all("select id from uploads")) this.forget(id);
  }

  async put(name: string, body: ReadableStream | Blob, type: string, size: number) {
    if (this.find(name)) return false;
    const [upload] = this.sql.all("insert into uploads default values returning id");
    const id = upload?.id as number;
    try {
      let got = 0;
      let number = 0;
      for await (const part of inParts(body instanceof Blob ? body.stream() : body)) {
        this.sql.all("insert into parts (upload, number, bytes) values (?, ?, ?)", [id, number, part]);
        got += part.length;
        number += 1;
      }
      if (got !== size) throw new Error("The file didn't arrive whole.");
      const saved = this.sql.transaction(() => {
        // Two uploads to one name: the first to finish stays.
        if (this.find(name)) return false;
        this.sql.all("insert into files (name, type, size, upload) values (?, ?, ?, ?)", [name, type, size, id]);
        this.sql.all("delete from uploads where id = ?", [id]);
        return true;
      });
      if (!saved) this.forget(id);
      return saved;
    } catch (error) {
      this.forget(id);
      throw error;
    }
  }

  async get(name: string, range?: Range): Promise<StoredFile | null> {
    const file = this.find(name);
    if (!file) return null;
    const { size, type, upload } = file as { size: number; type: string; upload: number };
    const from = !range ? 0 : "suffix" in range ? Math.max(0, size - range.suffix) : range.offset;
    if (from >= size && size > 0) throw new RangeError("That part of the file doesn't exist.");
    const wanted = range && "length" in range && range.length ? range.length : size;
    const length = Math.min(wanted, size - from);
    return { body: this.read(upload, from, length), size, type, from, length };
  }

  async list(prefix: string, cursor = "") {
    // Names hold only letters, numbers and "/_-.", which all sort before "~".
    const files = this.sql.all(
      "select name, size from files where name >= ? and name < ? and name > ? order by name limit 1000",
      [prefix, `${prefix}~`, cursor]
    ) as { name: string; size: number }[];
    return { files, next: files.length === 1000 ? (files.at(-1)?.name ?? null) : null };
  }

  private find(name: string) {
    return this.sql.all("select type, size, upload from files where name = ?", [name])[0];
  }

  private forget(upload: number) {
    this.sql.all("delete from parts where upload = ?", [upload]);
    this.sql.all("delete from uploads where id = ?", [upload]);
  }

  /** One part at a time, as fast as it's taken. */
  private read(upload: number, from: number, length: number) {
    let at = from;
    const end = from + length;
    return new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (at >= end) return controller.close();
        const number = Math.floor(at / partBytes);
        const [part] = this.sql.all("select bytes from parts where upload = ? and number = ?", [upload, number]);
        if (!part) return controller.error(new Error("A stored file has lost a part."));
        const start = at - number * partBytes;
        const piece = new Uint8Array(part.bytes).slice(start, start + end - at);
        at += piece.length;
        controller.enqueue(piece);
      }
    });
  }
}

/** The same bytes, in pieces of exactly `partBytes` and one last smaller one. */
async function* inParts(body: ReadableStream<Uint8Array>) {
  let part = new Uint8Array(partBytes);
  let filled = 0;
  const reader = body.getReader();
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    for (let bytes = piece.value; bytes.length > 0; ) {
      const taken = bytes.subarray(0, partBytes - filled);
      part.set(taken, filled);
      filled += taken.length;
      bytes = bytes.subarray(taken.length);
      if (filled < partBytes) continue;
      yield part;
      part = new Uint8Array(partBytes);
      filled = 0;
    }
  }
  if (filled > 0) yield part.slice(0, filled);
}
