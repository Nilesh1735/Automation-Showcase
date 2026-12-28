// Copies every database's rows and the stored files to a folder on this computer, puts such a copy back into an app
// that has lost them, or takes a database back to an earlier moment. The same file in SyncNine and its Console. A
// backup holds customers' details, so it never goes inside the code folder. See the README, "Backups".
//   npm run backup                                     saves everything in "SyncNine backups" in your user folder
//   npm run backup -- "D:/Some folder"                 or in another folder
//   npm run backup -- --put-back "<backup folder>"     puts it back; never over a database that's there
//   npm run backup -- --go-back <database> "2026-12-27T10:00:00+05:30"   any moment in the last 30 days
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Calls the app's /api/studio with the Studio's key. */
export function studio(site, key, fetcher = fetch) {
  return async (ask) => {
    const response = await fetcher(`${site}/api/studio`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(ask),
      signal: AbortSignal.timeout(60_000)
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(answer.error ?? `The app answered ${response.status}.`);
    return answer;
  };
}

/** Every row of every table, in the order a restore needs. */
export async function readDatabase(call, database) {
  /** @type {Record<string, any[]>} */
  const tables = {};
  for (const { name } of (await call({ do: "page", database })).rows) {
    const rows = [];
    for (let after = 0; after !== null; ) {
      const page = await call({ do: "page", database, table: name, after });
      rows.push(...page.rows);
      after = page.next;
    }
    tables[name] = rows;
  }
  return tables;
}

/** Every stored file's path, size and a link that works for an hour. */
export async function listFiles(call, database) {
  const files = [];
  for (let cursor; cursor !== null; ) {
    const page = await call({ do: "files", database, cursor });
    files.push(...page.files);
    cursor = page.next;
  }
  return files;
}

export async function putDatabaseBack(call, database, tables) {
  await call({ do: "start restore", database });
  for (const [table, rows] of Object.entries(tables))
    for (let at = 0; at < rows.length; at += 200)
      await call({ do: "put back", database, table, rows: rows.slice(at, at + 200) });
  await call({ do: "end restore", database });
}

const types = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  m4a: "audio/mp4",
  pdf: "application/pdf"
};
export const typeOf = (path) => types[path.split(".").at(-1)] ?? "application/octet-stream";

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

async function save(call, site, parent) {
  if (isInside(codeFolder(), parent))
    throw new Error("Choose a folder outside the code: a backup holds customers' details.");
  const stamp = new Date().toISOString().slice(0, 19).replace("T", " ").replaceAll(":", "");
  const folder = join(parent, `${new URL(site).host.replace(":", "-")} ${stamp}`);
  const working = `${folder} (unfinished)`;
  mkdirSync(working, { recursive: true });
  const { databases } = await call({ do: "list" });
  for (const database of databases) {
    const tables = await readDatabase(call, database);
    writeFileSync(join(working, `${database}.json`), JSON.stringify(tables));
    const root = join(working, "files", database);
    const files = await listFiles(call, database);
    for (const { path, address } of files) {
      const target = resolve(root, path);
      if (!target.startsWith(root + sep)) throw new Error("A stored file has a path that leaves its folder.");
      const response = await fetch(address, { signal: AbortSignal.timeout(300_000) });
      if (!response.ok) throw new Error(`A stored file couldn't be read (${response.status}).`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    }
    const count = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
    say(`${database}: ${count} rows, ${files.length} files`);
  }
  renameSync(working, folder);
  say(`Saved in ${folder}. It holds customers' details: keep it private.`);
}

async function putBack(call, folder) {
  const saved = readdirSync(folder).filter((name) => name.endsWith(".json"));
  if (saved.length === 0) throw new Error("There's no backup in that folder.");
  for (const name of saved) {
    const database = name.slice(0, -".json".length);
    await putDatabaseBack(call, database, JSON.parse(readFileSync(join(folder, name), "utf8")));
    const root = join(folder, "files", database);
    const files = existsSync(root)
      ? readdirSync(root, { recursive: true }).filter((path) => statSync(join(root, path)).isFile())
      : [];
    for (const file of files) {
      const path = file.replaceAll("\\", "/");
      const body = readFileSync(join(root, file));
      const { address } = await call({ do: "upload", database, path, size: body.length, type: typeOf(path) });
      const response = await fetch(address, { method: "PUT", body, signal: AbortSignal.timeout(300_000) });
      // 409: that file is still there.
      if (!response.ok && response.status !== 409)
        throw new Error(`${path} couldn't be put back (${response.status}).`);
    }
    say(`${database}: put back, with ${files.length} files`);
  }
}

async function main() {
  // .env.studio, because a folder with .env.local must not be deployed from.
  if (existsSync(".env.studio")) process.loadEnvFile(".env.studio");
  const site = (process.env.SITE_URL ?? "").replace(/\/$/, "");
  const key = process.env.STUDIO_KEY ?? "";
  if (!site || key.length < 32) throw new Error("Set SITE_URL and STUDIO_KEY in .env.studio first.");
  const call = studio(site, key);
  const [what, ...rest] = process.argv.slice(2);
  if (what === "--put-back") {
    if (!rest[0]) throw new Error("Which backup folder?");
    return putBack(call, resolve(rest[0]));
  }
  if (what === "--go-back") {
    const [database, time] = rest;
    if (!database || !time) throw new Error("Which database, and to which time?");
    const at = Number.isNaN(Date.parse(time)) ? time : new Date(time).toISOString();
    const { undo } = await call({ do: "go back", database, to: at });
    return say(
      `${database} is back as it was at ${at}.\nTo undo this: npm run backup -- --go-back ${database} "${undo}"`
    );
  }
  return save(call, site, resolve(what ?? join(homedir(), "SyncNine backups")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Something went wrong.");
    console.error("This isn't finished.");
    process.exitCode = 1;
  }
}
