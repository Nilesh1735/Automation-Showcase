import type { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { filePaths, isInside, readTable, restoreSql } from "../scripts/backup.mjs";
import { emptyWhenNew, leftOut, tables } from "../scripts/backup-tables.mjs";
import { migratedDatabase } from "./support/database";

const keys: Record<string, string> = tables;
const staff = "11111111-1111-4111-8111-111111111111";

/** A little of everything a backup must carry: quotes, line breaks, other scripts, JSON, lists and numbered rows. */
const sampleRows = `
insert into auth.users (id) values ('${staff}');
insert into public.staff (user_id, name, role) values ('${staff}', 'Owner', 'owner');
insert into public.contacts (id, channel, external_id, name) values
  ('22222222-2222-4222-8222-222222222222', 'whatsapp', '919800000001', 'Customer 1''s shop; नमस्ते');
insert into public.conversations (id, contact_id, channel, assignee) values
  ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 'whatsapp', '${staff}');
insert into public.messages (conversation_id, direction, sender, body, media, status, sent_by) values
  ('33333333-3333-4333-8333-333333333333', 'out', 'team', E'Line one\\nline "two" \\\\ $$ end', '{"path": "uploads/a.jpg"}', 'sent', '${staff}');
insert into public.rules (channel, trigger, name, keywords, action, reply) values
  ('whatsapp', 'message', 'Price', '{"price","how much, please"}', 'text', 'Hello');
insert into public.leads (contact_id, channel, source, answers, assignee, follow_up_on) values
  ('22222222-2222-4222-8222-222222222222', 'whatsapp', 'form', '{"When?": "Friday"}', '${staff}', '2027-01-05');
insert into public.lead_events (lead_id, kind, body, actor) select id, 'note', 'Call back', '${staff}' from public.leads;
insert into public.logs (area, body) values ('system', 'One'), ('system', 'Two');
update public.settings set last_tick_at = now(), lead_assignee = '${staff}';
`;

/** Every row of every table in the backup, as the API gives it. */
async function allTables(db: PGlite) {
  const rows: Record<string, Record<string, unknown>[]> = {};
  for (const [table, key] of Object.entries(keys)) {
    const { rows: found } = await db.query<{ row: Record<string, unknown> }>(
      `select row_to_json(t) as row from public.${table} t order by ${key}`
    );
    rows[table] = found.map((item) => item.row);
  }
  return rows;
}

describe("the backup", () => {
  it("covers every table, in the order of its key", async () => {
    const db = await migratedDatabase();
    const { rows } = await db.query<{ name: string; key: string }>(
      `select c.relname as name, a.attname as key from pg_class c join pg_index i on i.indrelid = c.oid and i.indisprimary
         join pg_attribute a on a.attrelid = c.oid and a.attnum = any (i.indkey)
         where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`
    );
    const found = Object.fromEntries(
      rows.filter((row) => !leftOut.includes(row.name)).map((row) => [row.name, row.key])
    );
    expect(found).toEqual(keys);
    expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining(leftOut));
  });

  it("puts everything back into a new project, and refuses one in use", async () => {
    const db = await migratedDatabase();
    await db.exec(sampleRows);
    const before = await allTables(db);
    const sql = restoreSql(before, emptyWhenNew);
    const fresh = await migratedDatabase();
    await fresh.exec(sql);
    const after = await allTables(fresh);
    // Staff sign-ins aren't in the backup, so who handled what is the one thing that doesn't come back.
    const unassigned = JSON.parse(JSON.stringify(before).replaceAll(`"${staff}"`, "null"));
    expect(after).toEqual(unassigned);
    // New rows carry on from the restored numbers.
    await fresh.exec("insert into public.logs (area, body) values ('system', 'Three')");
    const { rows } = await fresh.query<{ id: number }>("select id from public.logs order by id");
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
    await expect(fresh.exec(sql)).rejects.toThrow("already has data");
    expect(await allTables(db)).toEqual(before);
  });
});

describe("reading for the backup", () => {
  it("reads past 1,000 rows by key, and stops when a page fails", async () => {
    const rows = Array.from({ length: 2100 }, (_, index) => ({ id: index + 1 }));
    let failAt = Number.POSITIVE_INFINITY;
    const client = {
      from: () => {
        let above = 0;
        const query = {
          select: () => query,
          order: () => query,
          limit: () => query,
          gt: (_: string, value: number) => {
            above = value;
            return query;
          },
          // biome-ignore lint/suspicious/noThenProperty: the Supabase client's queries are awaited, so this is too.
          then: (resolve: (value: unknown) => void) =>
            resolve(
              above >= failAt
                ? { data: null, error: { message: "timed out" } }
                : { data: rows.filter((row) => row.id > above).slice(0, 1000), error: null }
            )
        };
        return query;
      }
    };
    expect(await readTable(client, "messages", "id")).toEqual(rows);
    failAt = 1000;
    await expect(readTable(client, "messages", "id")).rejects.toThrow("messages couldn't be read");
  });

  it("finds files in folders, and stays out of the code folder", async () => {
    const folders: Record<string, { name: string; id: string | null }[]> = {
      "": [{ name: "uploads", id: null }],
      uploads: [{ name: "2026-12", id: null }],
      "uploads/2026-12": [{ name: "a.jpg", id: "1" }]
    };
    const bucket = { list: async (folder: string) => ({ data: folders[folder] ?? [], error: null }) };
    expect(await filePaths(bucket)).toEqual(["uploads/2026-12/a.jpg"]);
    expect(isInside(process.cwd(), process.cwd())).toBe(true);
    expect(isInside(process.cwd(), `${process.cwd()}/backups`)).toBe(true);
    expect(isInside(process.cwd(), `${process.cwd()}/../backups`)).toBe(false);
  });
});
