import { directoryClient } from "@/lib/db/server";

/** One answer is kept this long, so a flood of checks can't become a flood of database calls. */
const keepMs = 15_000;
/** The scheduler runs every minute. */
const schedulerLateMs = 5 * 60_000;

let last: { at: number; problem: string } | null = null;

async function findProblem(now: number) {
  const { data, error } = await directoryClient().rpc("last_run", {}, 3000);
  if (error) return "database";
  return now - Date.parse(data ?? "") < schedulerLateMs ? "" : "scheduler";
}

/** Whether SyncNine works: its database answers and its scheduler has run. Anyone may ask, so it says nothing else. */
export async function GET() {
  const now = Date.now();
  if (!last || now - last.at > keepMs) last = { at: now, problem: await findProblem(now) };
  const { problem } = last;
  return Response.json(problem ? { ok: false, problem } : { ok: true }, {
    status: problem ? 503 : 200,
    headers: { "Cache-Control": "no-store" }
  });
}
