import { serviceClient } from "@/lib/db/server";

/** One answer is kept this long, so a flood of checks can't become a flood of database calls. */
const keepMs = 15_000;

let last: { at: number; problem: string } | null = null;

async function findProblem() {
  const { error } = await serviceClient().from("settings").select("offer_percent").maybeSingle();
  // A Console nobody has set up yet has no database, and works.
  return error && error.code !== "no-database" ? "database" : "";
}

/** Whether the Console works: its database answers. Anyone may ask, so it says nothing else. */
export async function GET() {
  const now = Date.now();
  if (!last || now - last.at > keepMs) last = { at: now, problem: await findProblem() };
  const { problem } = last;
  return Response.json(problem ? { ok: false, problem } : { ok: true }, {
    status: problem ? 503 : 200,
    headers: { "Cache-Control": "no-store" }
  });
}
