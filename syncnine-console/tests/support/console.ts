import { databaseClient } from "@/lib/db/client";
import { type Actor, Engine, type Row } from "@/lib/db/engine";
import { localSql } from "@/lib/db/local";
import { schema } from "@/lib/db/schema";

export const owner = "00000000-0000-4000-8000-000000000001";
export const admin = "00000000-0000-4000-8000-000000000002";

/** The Console's database in memory, with an owner and an admin. `clock.at` sets its time. */
export function testConsole() {
  const clock = { at: null as Date | null };
  const engine = new Engine(localSql(), schema, () => clock.at ?? new Date());
  engine.migrate();
  const as = (actor: Actor) =>
    databaseClient({
      run: async (query) => engine.run(structuredClone(query), actor),
      call: async (name, args) => engine.call(name, structuredClone(args), actor)
    });
  for (const [userId, name, role] of [
    [owner, "Owner", "owner"],
    [admin, "Admin", "admin"]
  ] as const) {
    engine.insert("accounts", { user_id: userId, email: `${role}@example.com`, password: "none" });
    engine.insert("staff", { user_id: userId, name, role });
  }
  return {
    engine,
    clock,
    server: as({ kind: "server" }),
    owner: as({ kind: "staff", userId: owner, role: "owner" }),
    admin: as({ kind: "staff", userId: admin, role: "admin" }),
    nobody: as({ kind: "nobody" }),
    row: (table: string, id: unknown): Row => engine.find(table, "id = ?", [String(id)])[0] ?? {}
  };
}
