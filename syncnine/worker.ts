// The Worker's entry: OpenNext's handler for the pages, plus what Next.js can't do here:
// - the databases themselves (Workspace: one per business; Directory: which businesses there are;
//   Files: one per business, its photos and videos),
// - open screens' live links (/api/live), stored files streamed without holding them in memory (/api/files),
// - a cron trigger (wrangler.jsonc) that runs each business's scheduler once a minute by calling /api/cron/tick inside
//   this same Worker with CRON_SECRET.
// Every outside call is counted per run (src/lib/call-budget.ts), so long jobs stop before Cloudflare's limit.
// @ts-expect-error: made by `opennextjs-cloudflare build`, so it exists only after a build.

import type { DurableObjectState } from "cloudflare:workers";
import handler from "./.open-next/worker.js";
import { callLimitFrom, countCall, withCallBudget } from "./src/lib/call-budget";
import { directorySchema } from "./src/lib/db/directory";
import { DatabaseObject } from "./src/lib/db/object";
import { schema } from "./src/lib/db/schema";
import { answerFile, type FilesNamespace, objectStore } from "./src/lib/files";
import { Files } from "./src/lib/files-object";
import { logProblem } from "./src/lib/problem";
import { readSigned } from "./src/lib/session";
import { liveSessionCookie, signingKey } from "./src/lib/signing";

type Remote = Pick<DatabaseObject<Env>, "run" | "call" | "fetch">;
type Namespace = { idFromName(name: string): unknown; get(id: unknown, options?: { locationHint: string }): Remote };
type Env = {
  SITE_URL?: string;
  CRON_SECRET?: string;
  SUBREQUEST_LIMIT?: string;
  WORKSPACES: Namespace;
  DIRECTORY: Namespace;
  FILES: FilesNamespace;
};
type Context = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };

/** One business's database. It exists once src/lib/workspaces.ts has made it. */
export class Workspace extends DatabaseObject<Env> {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env, schema);
  }
}

export class Directory extends DatabaseObject<Env> {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env, directorySchema);
    this.create();
  }
}

export { Files };

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  countCall();
  return realFetch(input, init);
}) as typeof fetch;

export default {
  fetch(request: Request, env: Env, ctx: Context): Promise<Response> | Response {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/live") return openLiveLink(request, env);
    if (pathname.startsWith("/api/files/")) return answerStoredFile(request, env);
    return withCallBudget(callLimitFrom(env.SUBREQUEST_LIMIT), () => handler.fetch(request, env, ctx));
  },
  scheduled(_event: unknown, env: Env, ctx: Context) {
    return withCallBudget(callLimitFrom(env.SUBREQUEST_LIMIT), () => runScheduled(env, ctx));
  }
};

async function answerStoredFile(request: Request, env: Env) {
  return answerFile(request, objectStore(env.FILES), await signingKey("file"));
}

/** A signed-in screen's websocket, straight to its business's database, which then says when something changed. */
async function openLiveLink(request: Request, env: Env) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Not found", { status: 404 });
  const { host } = new URL(request.url);
  if (URL.parse(request.headers.get("origin") ?? "")?.host !== host) return new Response("Forbidden", { status: 403 });
  const cookies = new Map(
    (request.headers.get("cookie") ?? "").split(/;\s*/).map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)] as const;
    })
  );
  const session = await readSigned(await signingKey("session"), "session", cookies.get(liveSessionCookie));
  if (!session) return new Response("Sign in first", { status: 401 });
  const database = env.WORKSPACES.get(env.WORKSPACES.idFromName(session.database), { locationHint: "apac" });
  const { data } = await database.call("who_is", { session: session.id }, "server");
  return data ? database.fetch(request) : new Response("Sign in first", { status: 401 });
}

/** How many businesses' schedulers run at the same moment. */
const together = 5;

async function runScheduled(env: Env, ctx: Context) {
  const secret = env.CRON_SECRET ?? "";
  if (secret.length < 32) {
    logProblem("CRON_SECRET is missing or shorter than 32 characters, so the scheduler can't run");
    return;
  }
  const directory = env.DIRECTORY.get(env.DIRECTORY.idFromName("directory"), { locationHint: "apac" });
  const { data, error } = await directory.call("list_workspaces", {}, "server");
  if (error) {
    logProblem("the scheduler couldn't read the directory", { code: error.code });
    return;
  }
  const site = (env.SITE_URL ?? "https://localhost").replace(/\/$/, "");
  const waiting = [...(data as string[])];
  const work = async () => {
    for (let workspace = waiting.shift(); workspace; workspace = waiting.shift()) {
      try {
        const request = new Request(`${site}/api/cron/tick`, {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "x-workspace": workspace }
        });
        const response: Response = await handler.fetch(request, env, ctx);
        if (!response.ok) logProblem("a workspace's scheduler failed", { workspace, status: response.status });
        // Read to its end: closing it early is an error in OpenNext's handler.
        await response.arrayBuffer();
      } catch (problem) {
        // One business's trouble never stops the others.
        logProblem("a workspace's scheduler failed", { workspace, error: String(problem) });
      }
    }
  };
  await Promise.all(Array.from({ length: together }, work));
  // What /api/health looks at.
  await directory.call("note_run", {}, "server");
}
