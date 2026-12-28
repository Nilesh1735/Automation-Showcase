import { sha256Hex } from "@/lib/crypto";
import { serviceClient } from "@/lib/db/server";
import { siteUrl } from "@/lib/env";
import { bearerKey, licenceAnswer } from "@/lib/licence";
import { memoryGate, visitorIp } from "@/lib/limiter";
import { logProblem } from "@/lib/problem";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** All clients' SyncNines ask from Cloudflare's own addresses, so this leaves room for a check from each. */
const checksAMinute = 1200;

/**
 * A client's SyncNine checks in every hour: "Authorization: Bearer <licence key>". Answers the subscription's status,
 * how long it's covered, and the pay link waiting, if any. A wrong key and an unknown key get the same answer.
 */
export async function GET(request: Request) {
  const key = bearerKey(request.headers.get("authorization"));
  if (!key) return json({ error: "licence key needed" }, 401);
  const ip = visitorIp((name) => request.headers.get(name));
  if (ip && !memoryGate("licence", ip, checksAMinute))
    return json({ error: "too many checks, try again in a minute" }, 429);
  const { data, error } = await serviceClient().rpc("licence_status", { hash: await sha256Hex(key) });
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
