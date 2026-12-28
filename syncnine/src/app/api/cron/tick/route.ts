import { safeEqual } from "@/lib/crypto";
import { workspacePattern } from "@/lib/db/directory";
import { cronSecret } from "@/lib/env";
import { runScheduler } from "@/lib/scheduler";
import { inWorkspace } from "@/lib/workspace";

/**
 * One business's scheduler run: due campaigns and posts, and Instagram videos still processing. The Worker's cron
 * trigger (worker.ts) calls this every minute for each business with CRON_SECRET. Without the secret set, it never
 * runs.
 */
export async function POST(request: Request) {
  const secret = cronSecret();
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (secret.length < 32 || !safeEqual(given, secret)) return new Response("Forbidden", { status: 403 });
  const workspace = request.headers.get("x-workspace") ?? "";
  if (!workspacePattern.test(workspace)) return new Response("Which workspace?", { status: 400 });
  return Response.json(await inWorkspace(workspace, () => runScheduler()));
}
