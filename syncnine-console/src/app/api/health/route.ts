import { serviceClient } from "@/lib/supabase/server";

/** One answer is kept this long, so a flood of checks can't become a flood of database calls. */
const keepMs = 15_000;

let last: { at: number; problem: string } | null = null;

async function findProblem() {
  try {
    const { data, error } = await serviceClient()
      .from("settings")
      .select("offer_percent")
      .eq("id", true)
      .retry(false)
      .abortSignal(AbortSignal.timeout(3000))
      .maybeSingle();
    return error || !data ? "database" : "";
  } catch {
    return "database";
  }
}

/** Whether the console works: its database answers. Anyone may ask, so it says nothing else. */
export async function GET() {
  const now = Date.now();
  if (!last || now - last.at > keepMs) last = { at: now, problem: await findProblem() };
  const { problem } = last;
  return Response.json(problem ? { ok: false, problem } : { ok: true }, {
    status: problem ? 503 : 200,
    headers: { "Cache-Control": "no-store" }
  });
}
