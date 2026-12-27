// The Worker's entry: OpenNext's handler for every request, plus a cron trigger (wrangler.jsonc) that runs the
// scheduler once a minute by calling /api/cron/tick inside this same Worker with CRON_SECRET.
// Every outside call is counted per run (src/lib/call-budget.ts), so long jobs stop before Cloudflare's limit.
// @ts-expect-error: made by `opennextjs-cloudflare build`, so it exists only after a build.
import handler from "./.open-next/worker.js";
import { callLimitFrom, countCall, withCallBudget } from "./src/lib/call-budget";
import { logProblem } from "./src/lib/problem";

type Env = { SITE_URL?: string; CRON_SECRET?: string; SUBREQUEST_LIMIT?: string };
type Context = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  countCall();
  return realFetch(input, init);
}) as typeof fetch;

export default {
  fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    return withCallBudget(callLimitFrom(env.SUBREQUEST_LIMIT), () => handler.fetch(request, env, ctx));
  },
  scheduled(event: unknown, env: Env, ctx: Context) {
    return withCallBudget(callLimitFrom(env.SUBREQUEST_LIMIT), () => runScheduled(event, env, ctx));
  }
};

async function runScheduled(_event: unknown, env: Env, ctx: Context) {
  const secret = env.CRON_SECRET ?? "";
  if (secret.length < 32) {
    logProblem("CRON_SECRET is missing or shorter than 32 characters, so the scheduler can't run");
    return;
  }
  const site = (env.SITE_URL ?? "https://localhost").replace(/\/$/, "");
  const request = new Request(`${site}/api/cron/tick`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` }
  });
  const response: Response = await handler.fetch(request, env, ctx);
  if (!response.ok) logProblem("the scheduler failed", { status: response.status });
}
