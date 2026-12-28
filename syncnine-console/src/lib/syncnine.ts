import "server-only";
import { serviceClient } from "@/lib/db/server";
import { studioKey, syncnineUrl } from "@/lib/env";
import { logProblem } from "@/lib/problem";

type Ask =
  | { do: "make"; client: string; business: string; name: string; email: string; licence: string }
  | { do: "link"; workspace: string }
  | { do: "check in"; workspace: string };
type Answer = { ok: boolean; status: number; answer: Record<string, unknown> };

/** Asks SyncNine, which serves every client, with the Studio's key. Status 0 means no answer. */
export async function askSyncNine(ask: Ask): Promise<Answer> {
  const site = syncnineUrl();
  if (!site || studioKey().length < 32) {
    logProblem("SYNCNINE_URL or STUDIO_KEY isn't set, so SyncNine can't be asked");
    return { ok: false, status: 0, answer: {} };
  }
  try {
    const response = await fetch(`${site}/api/studio`, {
      method: "POST",
      headers: { Authorization: `Bearer ${studioKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify(ask),
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000)
    });
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) logProblem("SyncNine refused a call", { call: ask.do, status: response.status });
    return { ok: response.ok, status: response.status, answer };
  } catch (error) {
    logProblem("SyncNine didn't answer", { call: ask.do, error: error instanceof Error ? error.name : "error" });
    return { ok: false, status: 0, answer: {} };
  }
}

/**
 * After a change to a subscription: has the client's SyncNine check in at once instead of within the hour. Answers
 * whether it did. When it didn't, the hourly check still finds the change.
 */
export async function checkInNow(client: string) {
  const { data } = await serviceClient().from("clients").select("workspace").eq("id", client).maybeSingle();
  if (!data?.workspace) return false;
  const { ok, answer } = await askSyncNine({ do: "check in", workspace: data.workspace });
  return ok && !["off", "failed"].includes(String(answer.status));
}
