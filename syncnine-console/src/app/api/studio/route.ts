import { z } from "zod";
import { readCappedText } from "@/lib/body";
import { safeEqual } from "@/lib/crypto";
import { consoleDatabase, serviceClient } from "@/lib/db/server";
import { answerBackup, type Backed, backupAsks, maxStudioBytes } from "@/lib/db/studio";
import { siteUrl, studioKey } from "@/lib/env";
import { logProblem } from "@/lib/problem";
import { newPasswordLink } from "@/lib/sign-in";
import { databaseName } from "@/lib/signing";

const asked = z.discriminatedUnion("do", [
  z.object({
    do: z.literal("sign-in link"),
    email: z.email().max(254).toLowerCase(),
    name: z.string().trim().max(80).default(""),
    role: z.enum(["owner", "admin"]).default("owner")
  }),
  ...backupAsks
]);

const answer = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const backed: Backed = {
  async names() {
    const { rows } = await (await consoleDatabase()).page();
    return rows.length > 0 ? [databaseName] : [];
  },
  async database(name) {
    if (name !== databaseName) throw new Error(`The Console has one database, called ${databaseName}.`);
    return consoleDatabase();
  },
  known: async () => undefined
};

/**
 * A one-time link for choosing a password. Someone who isn't on the team yet is added, which needs their name. The
 * first one ever makes the database.
 */
async function signInLink({ email, name, role }: { email: string; name: string; role: string }) {
  await (await consoleDatabase()).create();
  const db = serviceClient();
  const known = await db.from("accounts").select("user_id").eq("email", email).maybeSingle();
  if (known.error) throw new Error(known.error.message);
  let id = known.data?.user_id;
  if (!id) {
    if (!name) return answer({ error: "They aren't on the team yet. Give their name too." }, 404);
    const added = await db.rpc("add_account", { email, name, role });
    if (added.error) throw new Error(added.error.message);
    id = added.data.user_id;
  }
  const { value, id: link } = await newPasswordLink();
  const saved = await db.rpc("make_link", { user_id: id, link });
  if (saved.error) throw new Error(saved.error.message);
  return answer({ link: `${siteUrl()}/password?key=${value}` });
}

/**
 * For the Studio only, with STUDIO_KEY: sign-in links for its own team (scripts/sign-in-link.mjs), and the backup tool
 * (scripts/backup.mjs). Without the key set, it's closed.
 */
export async function POST(request: Request) {
  const key = studioKey();
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (key.length < 32 || !safeEqual(given, key)) return answer({ error: "Forbidden" }, 403);
  const text = await readCappedText(request, maxStudioBytes);
  const wanted = asked.safeParse(parsed(text));
  if (!wanted.success) return answer({ error: z.prettifyError(wanted.error) }, 400);
  const ask = wanted.data;
  try {
    return ask.do === "sign-in link" ? await signInLink(ask) : answer(await answerBackup(ask, backed));
  } catch (error) {
    const problem = error instanceof Error ? error.message : String(error);
    logProblem("a call from the Studio failed", { call: ask.do, error: problem });
    // Only the Studio sees this, so it says what happened.
    return answer({ error: problem }, 500);
  }
}

function parsed(text: string | null) {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return null;
  }
}
