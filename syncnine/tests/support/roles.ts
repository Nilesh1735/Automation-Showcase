import type { PGlite } from "@electric-sql/pglite";

export type Outcome = { ok: boolean; rows: Record<string, unknown>[]; affected: number; error: string };

/** Runs one query and answers with its rows or its error. */
export async function attempt(db: PGlite, sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query<Record<string, unknown>>(sql, params);
    return { ok: true, rows: result.rows, affected: result.affectedRows ?? 0, error: "" };
  } catch (error) {
    return { ok: false, rows: [], affected: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Runs queries the way PostgREST does for a request: as a role, with the signed-in user's id. */
export async function as<T>(
  db: PGlite,
  role: "anon" | "authenticated" | "service_role",
  userId: string | null,
  run: () => Promise<T>
) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}
