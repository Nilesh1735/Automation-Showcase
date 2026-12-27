import { siteUrl } from "@/lib/env";
import { bearerKey, licenceAnswer, sha256Hex } from "@/lib/licence";
import { memoryGate, visitorIp } from "@/lib/limiter";
import { logProblem } from "@/lib/problem";
import { serviceClient } from "@/lib/supabase/server";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A client copy's hourly check: "Authorization: Bearer <licence key>". Answers the subscription's status, how long
 * it's covered, and the pay link waiting, if any. A wrong key and an unknown key get the same answer.
 */
export async function GET(request: Request) {
  const key = bearerKey(request.headers.get("authorization"));
  if (!key) return json({ error: "licence key needed" }, 401);
  // Each copy asks once an hour; many keys from one network in a minute is someone guessing.
  const ip = visitorIp((name) => request.headers.get(name));
  if (ip && !memoryGate("licence", ip, 60)) return json({ error: "too many checks, try again in a minute" }, 429);
  const { data, error } = await serviceClient().rpc("licence_status", { p_hash: await sha256Hex(key) });
  if (error) {
    logProblem("a licence check failed", { code: error.code });
    return json({ error: "try again later" }, 503);
  }
  if (data === null) return json({ error: "licence key needed" }, 401);
  const answer = licenceAnswer(data, siteUrl());
  if (!answer) {
    logProblem("a licence check got an unexpected row");
    return json({ error: "try again later" }, 503);
  }
  return json(answer);
}
