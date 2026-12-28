import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { databaseClient } from "@/lib/db/client";
import type { Reply, Who } from "@/lib/db/database";
import type { Query, Row } from "@/lib/db/engine";
import { currentSession } from "@/lib/sign-in";
import { databaseName } from "@/lib/signing";

/** The database's methods, whether it runs on Cloudflare (src/lib/db/object.ts) or here in `next dev` (local.ts). */
export type Remote = {
  run(query: Query, who: Who): Promise<Reply>;
  call(name: string, args: Row, who: Who): Promise<Reply>;
  create(): Promise<void>;
  page(table?: string, after?: number): Promise<{ rows: Row[]; next: number | null }>;
  startRestore(): Promise<void>;
  putBack(table: string, rows: Row[]): Promise<void>;
  endRestore(): Promise<void>;
  goBack(to: string): Promise<string>;
};
type Namespace = { idFromName(name: string): unknown; get(id: unknown, options?: { locationHint: string }): Remote };

export async function consoleDatabase(): Promise<Remote> {
  if (process.env.NODE_ENV !== "production") {
    const { localRemote } = await import("@/lib/db/local-remote");
    return localRemote(databaseName);
  }
  const { CONSOLE: namespace } = getCloudflareContext().env as unknown as { CONSOLE?: Namespace };
  if (!namespace) throw new Error("CONSOLE isn't set up in wrangler.jsonc.");
  // Near the people who use it.
  return namespace.get(namespace.idFromName(databaseName), { locationHint: "apac" });
}

const clientFor = (who: () => Promise<Who>) =>
  databaseClient({
    run: async (query) => (await consoleDatabase()).run(query, await who()),
    call: async (name, args) => (await consoleDatabase()).call(name, args, await who())
  });

/** As the server: no access rules apply. Only for code that has already checked the request (a key or a secret). */
export const serviceClient = () => clientFor(async () => "server");

/** As the signed-in staff member, so the access rules in schema.ts apply. */
export const staffClient = () => clientFor(async () => ({ session: (await currentSession())?.id ?? "" }));
