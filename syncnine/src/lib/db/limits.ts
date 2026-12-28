import { DbError, type DbFunction, type Row, type Table } from "@/lib/db/engine";
import { now } from "@/lib/db/shared";

/** Per-network limits, counted exactly (src/lib/limiter.ts asks). The same file in SyncNine and its Console. */
export const hitTables = `
create table visitor_hits (
  id integer primary key autoincrement,
  kind text not null,
  visitor text not null,
  created_at text not null default ${now}
) strict;
create index visitor_hits_lookup on visitor_hits (kind, visitor, created_at);
create index visitor_hits_age on visitor_hits (created_at);
`;

export const hitColumns: Record<string, Table> = {
  visitor_hits: {
    key: "id",
    passing: true,
    columns: { id: "number", kind: "text", visitor: "text", created_at: "time" }
  }
};

const minute = 60_000;
const hour = 60 * minute;

/**
 * Takes one hit if every check is within its limits, or none and says when to try again. A database runs one of
 * these at a time, so two tries at the same moment can't both take the last place.
 */
export const visitorTake = (kinds: string[]): DbFunction => ({
  access: "server",
  run: ({ hit_kind: kind, checks }, { engine, now: at }) => {
    if (!kinds.includes(kind) || !Array.isArray(checks) || checks.length < 1 || checks.length > 4)
      throw new DbError("P0001", "visitor_take: invalid arguments");
    const { sql } = engine;
    const before = (ms: number) => new Date(at.getTime() - ms).toISOString();
    sql.all("delete from visitor_hits where created_at < ? returning id", [before(hour)]);
    let refused: { until: number; scope: string } | null = null;
    for (const check of checks as Row[]) {
      const { visitor, per_minute: perMinute, per_hour: perHour } = check;
      const whole = (value: unknown) => Number.isInteger(value) && (value as number) >= 1;
      if (!/^[0-9a-f]{64}$/.test(String(visitor)) || !whole(perMinute) || !whole(perHour))
        throw new DbError("P0001", "visitor_take: invalid check");
      for (const [limit, ms] of [
        [perHour, hour],
        [perMinute, minute]
      ] as const) {
        // The hit whose going frees a place: the limit-th newest.
        const last = sql.all(
          "select created_at from visitor_hits where kind = ? and visitor = ? and created_at > ? order by created_at desc, id desc limit 1 offset ?",
          [kind, visitor, before(ms), limit - 1]
        )[0];
        if (!last) continue;
        const until = Date.parse(last.created_at) + ms;
        if (!refused || until > refused.until) refused = { until, scope: check.scope };
      }
    }
    if (refused)
      return {
        ok: false,
        scope: refused.scope,
        retry_after: Math.max(1, Math.ceil((refused.until - at.getTime()) / 1000))
      };
    const ids = (checks as Row[]).map(
      ({ visitor }) =>
        sql.all("insert into visitor_hits (kind, visitor, created_at) values (?, ?, ?) returning id", [
          kind,
          visitor,
          at.toISOString()
        ])[0]?.id
    );
    return { ok: true, ids };
  }
});

export const visitorRelease: DbFunction = {
  access: "server",
  run: ({ hit_ids: ids }, { engine }) => {
    engine.sql.all("delete from visitor_hits where id in (select value from json_each(?)) returning id", [
      JSON.stringify(Array.isArray(ids) ? ids.slice(0, 4) : [])
    ]);
    return null;
  }
};
