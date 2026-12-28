import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { cache } from "react";
import { readSigned, type Signed } from "@/lib/session";
import { sessionCookie, signingKey } from "@/lib/signing";

/**
 * Which business a piece of work is for. Each has its own database and files, and one copy of SyncNine serves all of
 * them. A signed-in request says so in its cookie; a webhook or the scheduler names it with `inWorkspace`.
 */
const working = new AsyncLocalStorage<string>();

export const inWorkspace = <T>(workspace: string, run: () => T): T => working.run(workspace, run);

/** The sign-in cookie, if this app made it. Whether the session still counts is the database's to say. */
export const currentSession = cache(
  async (): Promise<Signed | null> =>
    readSigned(await signingKey("session"), "session", (await cookies()).get(sessionCookie)?.value)
);

export async function currentWorkspace() {
  const workspace = working.getStore() ?? (await currentSession())?.database;
  if (!workspace) throw new Error("This work isn't for any workspace.");
  return workspace;
}
