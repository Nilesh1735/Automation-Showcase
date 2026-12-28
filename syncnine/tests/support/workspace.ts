import { databaseClient } from "@/lib/db/client";
import { type Actor, Engine, type Row } from "@/lib/db/engine";
import { localSql } from "@/lib/db/local";
import { schema } from "@/lib/db/schema";

export const owner = "00000000-0000-4000-8000-000000000001";
export const admin = "00000000-0000-4000-8000-000000000002";
export const agent = "00000000-0000-4000-8000-000000000003";

/**
 * A business's database in memory, with an owner, an admin and an agent. `clock.at` sets its time, and a table named
 * in `down` answers with an error, as when the database can't be reached.
 */
export function testWorkspace() {
  const clock = { at: null as Date | null };
  const down = new Set<string>();
  const late = { data: null, count: null, error: { code: "", message: "timed out" } };
  const engine = new Engine(localSql(), schema, () => clock.at ?? new Date());
  engine.migrate();
  const as = (actor: Actor) =>
    databaseClient({
      run: async (query) => (down.has(query.table) ? late : engine.run(structuredClone(query), actor)),
      call: async (name, args) => engine.call(name, structuredClone(args), actor)
    });
  for (const [userId, name, role, day] of [
    [owner, "Owner", "owner", 1],
    [admin, "Admin", "admin", 2],
    [agent, "Agent", "agent", 3]
  ] as const) {
    engine.insert("accounts", { user_id: userId, email: `${role}@example.com`, password: "none" });
    engine.insert("staff", { user_id: userId, name, role, created_at: `2026-01-0${day}T00:00:00Z` });
  }
  const staff = (userId: string, role: string) => as({ kind: "staff", userId, role });
  return {
    engine,
    clock,
    down,
    as,
    server: as({ kind: "server" }),
    owner: staff(owner, "owner"),
    admin: staff(admin, "admin"),
    agent: staff(agent, "agent"),
    nobody: as({ kind: "nobody" }),
    row: (table: string, id: unknown): Row => engine.find(table, "id = ?", [String(id)])[0] ?? {}
  };
}
