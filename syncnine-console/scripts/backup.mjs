// Copies the database's rows and the stored files to a folder on this computer, with a restore.sql that puts the rows
// into a new project. It holds customers' details, so it never goes inside the code folder. See the README, "Backups".
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { buckets, emptyWhenNew, tables } from "./backup-tables.mjs";

const pageSize = 1000;

/** Every row of a table, a page at a time in the order of its key. */
export async function readTable(client, table, key) {
  const rows = [];
  for (;;) {
    let query = client.from(table).select("*").order(key).limit(pageSize);
    if (rows.length > 0) query = query.gt(key, rows.at(-1)[key]);
    const { data, error } = await query;
    if (error) throw new Error(`${table} couldn't be read: ${error.message}`);
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

/** SQL that puts the rows into a new project: all of them or, if anything fails, none. */
export function restoreSql(rowsByTable, guard) {
  const names = Object.keys(rowsByTable);
  const parts = [
    "begin;",
    `do $$ begin if exists (select 1 from public.${guard}) then raise exception 'This project already has data. Restore into a new one.'; end if; end $$;`,
    "-- Triggers and links between tables wait until every row is in.",
    "set local session_replication_role = replica;"
  ];
  for (const table of names) {
    const rows = rowsByTable[table];
    parts.push(`delete from public.${table};`);
    if (rows.length === 0) continue;
    const columns = Object.keys(rows[0])
      .map((name) => `"${name}"`)
      .join(", ");
    for (let start = 0; start < rows.length; start += 500) {
      const json = JSON.stringify(rows.slice(start, start + 500)).replaceAll("'", "''");
      parts.push(
        `insert into public.${table} (${columns}) overriding system value select ${columns} from json_populate_recordset(null::public.${table}, '${json}');`
      );
    }
  }
  parts.push(
    "-- New rows are numbered after the restored ones.",
    `do $$ declare item record; begin
  for item in select table_name, column_name,
      coalesce(pg_get_serial_sequence('public.' || table_name, column_name), substring(column_default from '''([^'']+)''')) as counter
    from information_schema.columns
    where table_schema = 'public' and (is_identity = 'YES' or column_default like 'nextval(%')
      and table_name in (${names.map((name) => `'${name}'`).join(", ")})
  loop
    execute format('select setval(%L, greatest((select max(%I) from public.%I), 1))',
      item.counter, item.column_name, item.table_name);
  end loop;
end $$;`,
    "-- Staff sign-ins aren't in the backup, so nobody is set as handling anything.",
    `do $$ declare link record; begin
  for link in select conrelid::regclass as from_table, attname from pg_constraint
    join pg_attribute on attrelid = conrelid and attnum = conkey[1]
    where contype = 'f' and confrelid = 'public.staff'::regclass
  loop
    execute format('update %s set %I = null where %I is not null', link.from_table, link.attname, link.attname);
  end loop;
end $$;`,
    "commit;"
  );
  return `${parts.join("\n")}\n`;
}

/** Every file's path in a bucket, folders included. */
export async function filePaths(bucket, folder = "") {
  const paths = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await bucket.list(folder, {
      limit: pageSize,
      offset,
      sortBy: { column: "name", order: "asc" }
    });
    if (error) throw new Error(`The list of files couldn't be read: ${error.message}`);
    for (const item of data) {
      const path = folder ? `${folder}/${item.name}` : item.name;
      // A folder has no id.
      if (item.id) paths.push(path);
      else paths.push(...(await filePaths(bucket, path)));
    }
    if (data.length < pageSize) return paths;
  }
}

/** The repository this script is in, or the app's own folder when it isn't in one. */
function codeFolder() {
  const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (let folder = app; folder !== dirname(folder); folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return folder;
  }
  return app;
}

/** Whether `folder` is `parent` or somewhere under it. */
export function isInside(parent, folder) {
  const way = relative(parent, folder);
  return way === "" || !(isAbsolute(way) || way === ".." || way.startsWith(`..${sep}`));
}

const say = (text) => process.stdout.write(`${text}\n`);

async function main() {
  // .env.backup, because a folder with .env.local must not be deployed from.
  for (const file of [".env.backup", ".env.local"]) if (existsSync(file)) process.loadEnvFile(file);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.backup first.");

  const parent = resolve(process.argv[2] ?? join(homedir(), "SyncNine backups"));
  if (isInside(codeFolder(), parent))
    throw new Error("Choose a folder outside the code: a backup holds customers' details.");

  const project = new URL(url).hostname.split(".")[0];
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "");
  const folder = join(parent, `${project} ${stamp}`);
  const working = `${folder} (unfinished)`;
  mkdirSync(working, { recursive: true });
  const client = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const rows = {};
  for (const [table, key] of Object.entries(tables)) {
    rows[table] = await readTable(client, table, key);
    say(`${table}: ${rows[table].length}`);
  }
  writeFileSync(join(working, "restore.sql"), restoreSql(rows, emptyWhenNew));

  for (const name of buckets) {
    const bucket = client.storage.from(name);
    const paths = await filePaths(bucket);
    const root = join(working, "files", name);
    for (const path of paths) {
      const target = resolve(root, path);
      if (!target.startsWith(root + sep)) throw new Error("A stored file has a path that leaves its folder.");
      const { data, error } = await bucket.download(path);
      if (error) throw new Error(`A stored file couldn't be read: ${error.message}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.from(await data.arrayBuffer()));
    }
    say(`${name} files: ${paths.length}`);
  }
  renameSync(working, folder);
  say(`Saved in ${folder}. It holds customers' details: keep it private.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Something went wrong.");
    console.error("This backup is not complete.");
    process.exitCode = 1;
  }
}
