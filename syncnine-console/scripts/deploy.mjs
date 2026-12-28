// Builds this app, puts it live, then checks the live copy. If the new version doesn't work, the one before it goes
// back. Each database takes a new version's table changes when it's next opened, and a rollback doesn't undo them: only
// add things the older code can ignore.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** The version all visitors get, from `wrangler deployments status --json`. "" when there is none or it's split. */
export function liveVersion(json) {
  try {
    const versions = JSON.parse(json).versions ?? [];
    const [only] = versions;
    return versions.length === 1 && only.percentage === 100 && /^[0-9a-f-]{36}$/.test(only.version_id)
      ? only.version_id
      : "";
  } catch {
    return "";
  }
}

/** Asks the live copy until it answers well three times in a row. Returns what was wrong, or "" when it works. */
export async function checkLive(site, { fetcher = fetch, tries = 24, gapMs = 10_000 } = {}) {
  let good = 0;
  let problem = "it was never checked";
  for (let attempt = 0; attempt < tries; attempt += 1) {
    if (attempt > 0) await wait(gapMs);
    problem = "";
    for (const path of ["/login", "/api/health"]) {
      try {
        const answer = await fetcher(`${site}${path}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
        if (answer.status !== 200) problem = `${path} answered ${answer.status}`;
      } catch (error) {
        problem = `${path} didn't answer (${error instanceof Error ? error.name : "error"})`;
      }
      if (problem) break;
    }
    good = problem ? 0 : good + 1;
    if (good === 3) return "";
  }
  return problem || "it didn't answer three times in a row";
}

const say = (text) => process.stdout.write(`${text}\n`);

function wrangler(args, options = {}) {
  return spawnSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    // npx is a .cmd file on Windows, which only a shell can start. Every argument here is fixed or a version id.
    shell: process.platform === "win32",
    env: { ...process.env, OPEN_NEXT_DEPLOY: "true" },
    ...options
  });
}

async function main() {
  if (existsSync(".env.local")) throw new Error("Deploy from a folder without .env.local: it would be uploaded.");
  const site = /"SITE_URL":\s*"(https:\/\/[^"]+)"/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1];
  if (!site) throw new Error("wrangler.jsonc has no https SITE_URL.");

  const before = liveVersion(wrangler(["deployments", "status", "--json"]).stdout ?? "");
  say(before ? `Live now: version ${before}.` : "No earlier version found, so there is nothing to go back to.");

  const build = spawnSync("npm", ["run", "cf:build"], { stdio: "inherit", shell: process.platform === "win32" });
  if (build.status !== 0) throw new Error("The build failed. Nothing was changed.");
  if (wrangler(["deploy"], { stdio: "inherit" }).status !== 0) throw new Error("The deploy failed. See above.");

  say(`Checking ${site} (up to a few minutes)...`);
  const problem = await checkLive(site);
  if (!problem) return say("The new version is live and working.");
  if (!before) throw new Error(`The new version doesn't work (${problem}), and there is no earlier one to go back to.`);

  say(`The new version doesn't work (${problem}). Putting ${before} back.`);
  const back = wrangler(["rollback", before, "--yes", "--message", "live-check-failed"], { stdio: "inherit" });
  if (back.status !== 0) throw new Error(`Going back failed. Run: npx wrangler rollback ${before}`);
  throw new Error(`The earlier version is live again. What was wrong: ${problem}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Something went wrong.");
    process.exitCode = 1;
  }
}
