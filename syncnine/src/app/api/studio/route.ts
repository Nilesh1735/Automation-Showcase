import { z } from "zod";
import { readCappedText } from "@/lib/body";
import { safeEqual } from "@/lib/crypto";
import { workspacePattern } from "@/lib/db/directory";
import { directoryClient, workspaceClient, workspaceRemote } from "@/lib/db/server";
import { answerBackup, type Backed, backupAsks, maxStudioBytes } from "@/lib/db/studio";
import { siteUrl, studioKey } from "@/lib/env";
import { fileAddress, uploadAddress } from "@/lib/files";
import { logProblem } from "@/lib/problem";
import { signingKey } from "@/lib/signing";
import { fileStore } from "@/lib/storage";
import { checkLicence } from "@/lib/subscription";
import { inWorkspace } from "@/lib/workspace";
import { makeWorkspace, ownerLink } from "@/lib/workspaces";

const asked = z.discriminatedUnion("do", [
  z.object({
    do: z.literal("make"),
    client: z.uuid().optional(),
    business: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(80),
    email: z.email().max(254).toLowerCase(),
    licence: z.string().regex(/^(snl_[A-Za-z0-9_-]{43})?$/)
  }),
  z.object({ do: z.literal("link"), workspace: z.string().regex(workspacePattern) }),
  z.object({ do: z.literal("check in"), workspace: z.string().regex(workspacePattern) }),
  ...backupAsks
]);

const answer = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Every business's database and files, for the backup tool. */
async function backed(): Promise<Backed> {
  const [store, secret] = await Promise.all([fileStore(), signingKey("file")]);
  return {
    async names() {
      const { data, error } = await directoryClient().rpc("list_workspaces");
      if (error) throw new Error(error.message);
      return data;
    },
    database: (name) => workspaceRemote(name),
    async known(workspace) {
      const { data, error } = await workspaceClient(workspace).from("accounts").select("email");
      if (error) throw new Error(error.message);
      const emails = data.map((account) => account.email);
      const listed = await directoryClient().rpc("relist_workspace", { workspace, emails });
      if (listed.error) throw new Error(listed.error.message);
    },
    files: {
      async list(database, cursor) {
        const { files, next } = await store.list(`${database}/`, cursor);
        const listed = files.map(async ({ name, size }) => ({
          path: name.slice(database.length + 1),
          size,
          address: `${siteUrl()}${await fileAddress(secret, name, 3600)}`
        }));
        return { files: await Promise.all(listed), next };
      },
      upload: async (database, path, about) =>
        `${siteUrl()}${await uploadAddress(secret, `${database}/${path}`, about)}`
    }
  };
}

/**
 * For the Studio only, with STUDIO_KEY: the Console makes workspaces and new password links here and says when a
 * subscription has changed, and the backup tool (scripts/backup.mjs) copies every business's rows and files or puts them back. Without the key set, it's closed.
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
    if (ask.do === "make") {
      const made = await makeWorkspace(ask);
      return made ? answer(made, 201) : answer({ error: "That email already signs in to SyncNine." }, 409);
    }
    if (ask.do === "link") {
      const link = await ownerLink(ask.workspace);
      return link ? answer({ link }) : answer({ error: "There's no such workspace." }, 404);
    }
    if (ask.do === "check in")
      return answer({ status: await inWorkspace(ask.workspace, () => checkLicence(new Date(), { early: true })) });
    return answer(await answerBackup(ask, await backed()));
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
