// Asks each live site whether it works and how fast it answers. .github/workflows/live-check.yml runs it every half
// hour; a failed run makes GitHub email the owner. Run it by hand with `node scripts/check-live.mjs`.
import { fileURLToPath } from "node:url";

const pages = [
  "https://automation.agentninestudio.com/",
  "https://syncnine.automation.agentninestudio.com/login",
  "https://console.automation.agentninestudio.com/login"
];
const healthChecks = [
  "https://syncnine.automation.agentninestudio.com/api/health",
  "https://console.automation.agentninestudio.com/api/health"
];

/** The fastest of three tries must beat this: one slow answer is a cold start, three are a problem. */
export const slowMs = 4000;

async function ask(address, fetcher) {
  const started = Date.now();
  try {
    const answer = await fetcher(address, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    const body = await answer.text();
    return { status: answer.status, body, ms: Date.now() - started };
  } catch {
    return { status: 0, body: "", ms: Date.now() - started };
  }
}

/** What's wrong with one address after three tries, or "" when it's fine. `note` says how it did. */
export async function checkAddress(address, isHealth, fetcher = fetch) {
  const tries = [];
  for (let attempt = 0; attempt < 3; attempt += 1) tries.push(await ask(address, fetcher));
  // A copy deployed before the health check existed asks for a sign-in there.
  if (isHealth && tries.every((item) => item.status === 401)) return { problem: "", note: "no health check there yet" };
  const good = tries.filter((item) => item.status === 200);
  if (good.length === 0) {
    const last = tries[2];
    const said = /"problem":"(database|scheduler)"/.exec(last.body)?.[1];
    return { problem: last.status ? `answered ${last.status}${said ? ` (${said})` : ""}` : "didn't answer", note: "" };
  }
  const fastest = Math.min(...good.map((item) => item.ms));
  return { problem: fastest > slowMs ? `slow: ${fastest} ms at best` : "", note: `${fastest} ms` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const addresses = [...pages.map((address) => [address, false]), ...healthChecks.map((address) => [address, true])];
  const results = await Promise.all(addresses.map(([address, isHealth]) => checkAddress(address, isHealth)));
  results.forEach(({ problem, note }, index) => {
    process.stdout.write(`${problem ? "PROBLEM" : "ok"}  ${addresses[index][0]}  ${problem || note}\n`);
  });
  if (results.some((result) => result.problem)) process.exitCode = 1;
}
