// Runs the Console and SyncNine on this computer as they run on Cloudflare: the real apps, in Cloudflare's own runtime,
// with databases of their own that start empty and are kept in .syncnine-preview in your user folder. Nothing here
// reaches the live copies.
//   npm run preview              builds what isn't built yet, starts both and prints the addresses
//   npm run preview -- --build   builds both again first, after a change to the code
// Ctrl+C stops both. Delete that folder to start empty again.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { studio } from "./backup.mjs";

const consoleFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const syncnineFolder = resolve(consoleFolder, "../syncnine");
// Not in this folder: Windows can't open a database whose whole path is over 260 characters, and this one can be long.
const data = join(homedir(), ".syncnine-preview");
// By number: "localhost" is tried over IPv6 first, which is slow on Windows.
const consoleSite = "http://127.0.0.1:3031";
const syncnineSite = "http://127.0.0.1:3030";
const owner = "owner@example.com";
const say = (text) => process.stdout.write(`${text}\n`);

/** Keys made on the first run, only for this computer. */
function keys() {
  const file = join(data, "keys.json");
  if (!existsSync(file)) {
    mkdirSync(data, { recursive: true });
    const made = {
      STUDIO_KEY: randomBytes(32).toString("hex"),
      CRON_SECRET: randomBytes(32).toString("hex"),
      SYNCNINE_ENCRYPTION_KEY: randomBytes(32).toString("base64")
    };
    writeFileSync(file, JSON.stringify(made));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

function build(folder, again) {
  if (!again && existsSync(join(folder, ".open-next", "worker.js"))) return;
  say(`Building ${folder}...`);
  const done = spawnSync("npm", ["run", "cf:build"], {
    cwd: folder,
    stdio: "inherit",
    shell: process.platform === "win32"
  });
  if (done.status !== 0) throw new Error("The build failed. See above.");
}

function start(folder, name, site, settings) {
  const vars = Object.entries({ SITE_URL: site, ...settings }).flatMap(([key, value]) => ["--var", `${key}:${value}`]);
  const wrangler = join(folder, "node_modules", "wrangler", "bin", "wrangler.js");
  const own = ["dev", "--port", new URL(site).port, "--no-infer-origin-from-routes", "--test-scheduled"];
  const kept = ["--log-level", "warn", "--persist-to", join(data, name)];
  // No keyboard for wrangler: its shortcuts would answer to what's typed here.
  return spawn(process.execPath, [wrangler, ...own, ...kept, ...vars], {
    cwd: folder,
    stdio: ["ignore", "inherit", "inherit"]
  });
}

async function answers(site) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const response = await fetch(`${site}/login`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (response?.ok) return;
    await wait(500);
  }
  throw new Error(`${site} didn't start. Is another program using its port?`);
}

async function main() {
  const again = process.argv.includes("--build");
  for (const folder of [syncnineFolder, consoleFolder]) build(folder, again);
  const { STUDIO_KEY, CRON_SECRET, SYNCNINE_ENCRYPTION_KEY } = keys();
  const apps = [
    start(consoleFolder, "syncnine-console", consoleSite, { STUDIO_KEY, SYNCNINE_URL: syncnineSite }),
    start(syncnineFolder, "syncnine", syncnineSite, {
      STUDIO_KEY,
      CRON_SECRET,
      SYNCNINE_ENCRYPTION_KEY,
      CONSOLE_URL: consoleSite,
      SUBREQUEST_LIMIT: "10000"
    })
  ];
  const stop = () => {
    for (const app of apps) app.kill();
    process.exit();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  for (const app of apps) app.on("exit", stop);

  await Promise.all([answers(consoleSite), answers(syncnineSite)]);
  const { link } = await studio(consoleSite, STUDIO_KEY)({ do: "sign-in link", email: owner, name: "Owner" });
  say(`\nConsole:  ${consoleSite}   sign in as ${owner}`);
  say(`SyncNine: ${syncnineSite}   for clients you make in the Console`);
  say(`\nFirst time, or forgot the password? Choose one here:\n${link}\n`);

  // Cloudflare runs the scheduler every minute; here nothing else does.
  for (;;) {
    await fetch(`${syncnineSite}/__scheduled?cron=*+*+*+*+*`, { signal: AbortSignal.timeout(60_000) })
      .then((response) => response.text())
      .catch(() => {});
    await wait(60_000);
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Something went wrong.");
  process.exit(1);
}
