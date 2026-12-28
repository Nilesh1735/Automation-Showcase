import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { databaseClient } from "@/lib/db/client";
import type { Reply, Who } from "@/lib/db/database";
import type { Query, Row } from "@/lib/db/engine";
import { currentSession, currentWorkspace } from "@/lib/workspace";

/** A database's methods, whether it runs on Cloudflare (src/lib/db/object.ts) or here in `next dev` (local.ts). */
export type Remote = {
  run(query: Query, who: Who): Promise<Reply>;
  call(name: string, args: Row, who: Who): Promise<Reply>;
  create(): Promise<void>;
  page(table?: string, after?: number): Promise<{ rows: Row[]; next: number | null }>;
  startRestore(): Promise<void>;
  putBack(table: string, rows: Row[]): Promise<void>;
  endRestore(): Promise<void>;
  goBack(to: string): Promise<string>;
  destroy(): Promise<void>;
};
type Namespace = { idFromName(name: string): unknown; get(id: unknown, options?: { locationHint: string }): Remote };

async function remote(binding: "WORKSPACES" | "DIRECTORY", name: string): Promise<Remote> {
  if (process.env.NODE_ENV !== "production") {
    const { localRemote } = await import("@/lib/db/local-remote");
    return localRemote(binding, name);
  }
  const namespace = (getCloudflareContext().env as unknown as Record<string, Namespace>)[binding];
  if (!namespace) throw new Error(`${binding} isn't set up in wrangler.jsonc.`);
  // New databases start near the people who use SyncNine.
  return namespace.get(namespace.idFromName(name), { locationHint: "apac" });
}

export const workspaceRemote = (workspace: string) => remote("WORKSPACES", workspace);
const directoryRemote = () => remote("DIRECTORY", "directory");

const clientFor = (where: () => Promise<Remote>, who: () => Promise<Who>) =>
  databaseClient({
    run: async (query) => (await where()).run(query, await who()),
    call: async (name, args) => (await where()).call(name, args, await who())
  });
const asServer = async (): Promise<Who> => "server";

/** Which businesses there are and which one an email signs in to (src/lib/db/directory.ts). */
export const directoryClient = () => clientFor(directoryRemote, asServer);

/** One business's database, by its id, as the server. */
export const workspaceClient = (workspace: string) => clientFor(() => workspaceRemote(workspace), asServer);

/**
 * The current business's database, as the server: no access rules apply. Only for code that has already checked the
 * request (a role, a signature or a secret).
 */
export const serviceClient = () => clientFor(async () => workspaceRemote(await currentWorkspace()), asServer);
export type ServiceClient = ReturnType<typeof serviceClient>;

/** The current business's database, as the signed-in staff member, so the access rules in schema.ts apply. */
export const staffClient = async () =>
  clientFor(
    async () => workspaceRemote(await currentWorkspace()),
    async () => ({ session: (await currentSession())?.id ?? "" })
  );
