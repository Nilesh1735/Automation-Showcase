// Gives the live SyncNine and Console the secret keys they need, without ever showing one. Needs `npx wrangler login`.
//   npm run set-keys             makes and sets what's missing, and never replaces SyncNine's own two keys
//   npm run set-keys -- --new    makes a new STUDIO_KEY: everyone signs in to the Console again
// STUDIO_KEY is the same in both, and is kept in .env.studio in each folder for the backup and sign-in link tools.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const consoleFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folders = { console: consoleFolder, syncnine: resolve(consoleFolder, "../syncnine") };

/**
 * Which keys to set on each app. `saved` is the STUDIO_KEY on this computer ("" for none), `live` the names each app
 * has already.
 */
export function wanted({ saved, live, again = false }) {
  const known = live.console.includes("STUDIO_KEY") || live.syncnine.includes("STUDIO_KEY");
  if (!saved && known && !again)
    throw new Error(
      "The live apps have a STUDIO_KEY that isn't on this computer. Copy .env.studio here, or make a new key with: npm run set-keys -- --new"
    );
  const studio = again || !saved ? randomBytes(32).toString("hex") : saved;
  /** @type {Record<string, string>} */
  const syncnine = { STUDIO_KEY: studio };
  // A new SYNCNINE_ENCRYPTION_KEY would lock SyncNine out of every client's Meta tokens.
  if (!live.syncnine.includes("SYNCNINE_ENCRYPTION_KEY"))
    syncnine.SYNCNINE_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  if (!live.syncnine.includes("CRON_SECRET")) syncnine.CRON_SECRET = randomBytes(32).toString("hex");
  return { syncnine, console: { STUDIO_KEY: studio } };
}

function wrangler(folder, args, input) {
  const program = join(folder, "node_modules", "wrangler", "bin", "wrangler.js");
  const done = spawnSync(process.execPath, [program, ...args], { cwd: folder, encoding: "utf8", input });
  if (done.status !== 0) throw new Error(`wrangler ${args.join(" ")} failed:\n${done.stderr || done.stdout}`);
  return done.stdout;
}

const siteOf = (folder) =>
  /"SITE_URL":\s*"(https:\/\/[^"]+)"/.exec(readFileSync(join(folder, "wrangler.jsonc"), "utf8"))?.[1] ?? "";

function main() {
  const namesOn = (folder) => JSON.parse(wrangler(folder, ["secret", "list"])).map(({ name }) => name);
  const live = { console: namesOn(folders.console), syncnine: namesOn(folders.syncnine) };
  const file = join(folders.console, ".env.studio");
  const saved = existsSync(file) ? (/^STUDIO_KEY=(\S+)/m.exec(readFileSync(file, "utf8"))?.[1] ?? "") : "";
  const keys = wanted({ saved, live, again: process.argv.includes("--new") });
  for (const app of ["syncnine", "console"]) {
    const folder = folders[app];
    // Kept here first, so a key that's live is never one nobody has.
    writeFileSync(join(folder, ".env.studio"), `SITE_URL=${siteOf(folder)}\nSTUDIO_KEY=${keys[app].STUDIO_KEY}\n`);
    for (const [name, value] of Object.entries(keys[app])) {
      wrangler(folder, ["secret", "put", name], value);
      process.stdout.write(`${app}: ${name} is set\n`);
    }
  }
  process.stdout.write("Both apps have their keys. .env.studio in each folder holds STUDIO_KEY: keep it private.\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Something went wrong.");
    process.exitCode = 1;
  }
}
