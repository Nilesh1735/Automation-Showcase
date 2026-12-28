import { localDatabase } from "@/lib/db/local";
import { schema } from "@/lib/db/schema";
import type { Remote } from "@/lib/db/server";

/** For `next dev`, where there are no Durable Objects: the same database as a file in this folder. */
export function localRemote(name: string): Remote {
  const database = localDatabase(name, schema);
  return {
    run: async (query, who) => database.run(structuredClone(query), who),
    call: async (called, args, who) => database.call(called, structuredClone(args), who),
    create: async () => database.create(),
    page: async (table, after) => database.page(table, after),
    startRestore: async () => database.startRestore(),
    putBack: async (table, rows) => database.putBack(table, rows),
    endRestore: async () => database.endRestore(),
    goBack: async () => {
      throw new Error("Only on Cloudflare.");
    }
  };
}
