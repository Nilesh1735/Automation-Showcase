import { directorySchema } from "@/lib/db/directory";
import { localDatabase } from "@/lib/db/local";
import { schema } from "@/lib/db/schema";
import type { Remote } from "@/lib/db/server";

/** For `next dev`, where there are no Durable Objects: the same databases as files in this folder. */
export function localRemote(binding: "WORKSPACES" | "DIRECTORY", name: string): Remote {
  const database = localDatabase(name, binding === "DIRECTORY" ? directorySchema : schema);
  // There is only one directory, so nobody has to ask for it to be made.
  if (binding === "DIRECTORY") database.create();
  const onlyOnCloudflare = async () => {
    throw new Error("Only on Cloudflare.");
  };
  return {
    run: async (query, who) => database.run(structuredClone(query), who),
    call: async (name, args, who) => database.call(name, structuredClone(args), who),
    create: async () => database.create(),
    page: async (table, after) => database.page(table, after),
    startRestore: async () => database.startRestore(),
    putBack: async (table, rows) => database.putBack(table, rows),
    endRestore: async () => database.endRestore(),
    goBack: onlyOnCloudflare,
    destroy: onlyOnCloudflare
  };
}
