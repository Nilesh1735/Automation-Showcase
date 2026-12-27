import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migratedDatabase } from "./support/database";

const owner = "00000000-0000-4000-8000-000000000001";
const admin = "00000000-0000-4000-8000-000000000002";
const agent = "00000000-0000-4000-8000-000000000003";
const stranger = "00000000-0000-4000-8000-000000000004";
const campaign = "20000000-0000-4000-8000-000000000001";

let db: PGlite;

type Outcome = { ok: boolean; rows: Record<string, unknown>[]; affected: number; error: string };

async function attempt(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query<Record<string, unknown>>(sql, params);
    return { ok: true, rows: result.rows, affected: result.affectedRows ?? 0, error: "" };
  } catch (error) {
    return { ok: false, rows: [], affected: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Runs queries the way PostgREST does for a request: as a role, with the signed-in user's id. */
async function as<T>(role: "anon" | "authenticated" | "service_role", userId: string | null, run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

beforeAll(async () => {
  db = await migratedDatabase();
  await db.exec(`
    insert into auth.users (id) values ('${owner}'), ('${admin}'), ('${agent}'), ('${stranger}');
    insert into public.staff (user_id, name, role)
      values ('${owner}', 'Owner', 'owner'), ('${admin}', 'Admin', 'admin'), ('${agent}', 'Agent', 'agent');
    insert into public.connection_secrets (kind, sealed) values ('whatsapp', 'v1.x.y');
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("server helpers (secret key)", () => {
  it("keeps one contact and one chat per person, without wiping a saved name", async () => {
    await as("service_role", null, async () => {
      const first = await attempt(
        "select * from public.ensure_conversation('whatsapp', '919800000001', 'Customer 1', '')"
      );
      expect(first.error).toBe("");
      expect(first.rows[0]?.created).toBe(true);
      const again = await attempt("select * from public.ensure_conversation('whatsapp', '919800000001', '', 'cust1')");
      expect(again.rows[0]?.created).toBe(false);
      expect(again.rows[0]?.conversation_id).toBe(first.rows[0]?.conversation_id);
      const contact = await attempt("select name, username from public.contacts where external_id = '919800000001'");
      expect(contact.rows[0]).toEqual({ name: "Customer 1", username: "cust1" });

      const bump = await attempt("select public.bump_conversation($1, true, now(), 'Hello')", [
        first.rows[0]?.conversation_id
      ]);
      expect(bump.error).toBe("");
      const chat = await attempt("select unread, last_preview from public.conversations where id = $1", [
        first.rows[0]?.conversation_id
      ]);
      expect(chat.rows[0]).toEqual({ unread: 1, last_preview: "Hello" });
    });
  });

  it("saves templates with Meta's name rules and counts campaign recipients", async () => {
    await as("service_role", null, async () => {
      const template = await attempt(
        "insert into public.templates (id, name, language, category, status) values ('10000000-0000-4000-8000-000000000001', 'order_update', 'en_US', 'UTILITY', 'APPROVED')"
      );
      expect(template.error).toBe("");
      expect(
        (await attempt("insert into public.templates (name, language, category) values ('Bad Name', 'en', 'UTILITY')"))
          .ok
      ).toBe(false);
      const created = await attempt(
        `insert into public.campaigns (id, name, template_id) values ('${campaign}', 'Test', '10000000-0000-4000-8000-000000000001')`
      );
      expect(created.error).toBe("");
      const recipients = await attempt(
        `insert into public.campaign_recipients (campaign_id, phone, status) values ('${campaign}', '919800000001', 'sent'), ('${campaign}', '919800000002', 'pending')`
      );
      expect(recipients.error).toBe("");
    });
  });

  it("limits sign-in attempts per network", async () => {
    await as("service_role", null, async () => {
      const checks = JSON.stringify([{ visitor: "a".repeat(64), per_minute: 1, per_hour: 5, scope: "network" }]);
      const first = await attempt("select public.visitor_take('sign_in', $1::jsonb) as r", [checks]);
      const second = await attempt("select public.visitor_take('sign_in', $1::jsonb) as r", [checks]);
      expect((first.rows[0]?.r as { ok: boolean } | undefined)?.ok).toBe(true);
      expect((second.rows[0]?.r as { ok: boolean } | undefined)?.ok).toBe(false);
    });
  });

  it("lets the webhook note its last delivery", async () => {
    await as("service_role", null, async () => {
      expect((await attempt("update public.settings set last_webhook_at = now() where id = true")).affected).toBe(1);
    });
  });
});

describe("collab posts", () => {
  it("takes up to three collaborators on Instagram photos, reels and carousels only", async () => {
    await as("service_role", null, async () => {
      const post = (channel: string, kind: string, names: string) =>
        attempt("insert into public.posts (channel, kind, collaborators) values ($1, $2, $3::text[])", [
          channel,
          kind,
          names
        ]);
      expect((await post("instagram", "photo", "{one,two,three}")).error).toBe("");
      expect((await post("instagram", "photo", "{one,two,three,four}")).ok).toBe(false);
      expect((await post("instagram", "story", "{one}")).ok).toBe(false);
      expect((await post("facebook", "photo", "{one}")).ok).toBe(false);
      expect((await post("facebook", "text", "{}")).error).toBe("");
      expect(
        (await attempt("insert into public.posts (channel, kind, paid_partnership) values ('facebook', 'photo', true)"))
          .ok
      ).toBe(false);
    });
  });
});

describe("signed out", () => {
  it("reads nothing and calls no helpers", async () => {
    await as("anon", null, async () => {
      for (const table of ["contacts", "messages", "connections", "connection_secrets", "settings", "staff", "logs"]) {
        expect((await attempt(`select * from public.${table} limit 1`)).ok, table).toBe(false);
      }
      expect((await attempt("select public.is_staff()")).ok).toBe(false);
      expect((await attempt("select * from public.ensure_conversation('whatsapp', '1', '', '')")).ok).toBe(false);
    });
  });
});

describe("signed in without a staff row", () => {
  it("sees nothing and can't make themselves staff", async () => {
    await as("authenticated", stranger, async () => {
      expect((await attempt("select * from public.connections")).rows).toHaveLength(0);
      expect((await attempt("select * from public.contacts")).rows).toHaveLength(0);
      expect(
        (await attempt(`insert into public.staff (user_id, name, role) values ('${stranger}', 'Me', 'owner')`)).ok
      ).toBe(false);
    });
  });
});

describe("agent", () => {
  it("works chats but can't touch tokens, settings, rules or roles", async () => {
    await as("authenticated", agent, async () => {
      expect((await attempt("select kind from public.connections")).rows).toHaveLength(4);
      expect((await attempt("select * from public.connection_secrets")).ok).toBe(false);
      expect(
        (await attempt("update public.contacts set is_lead = true where external_id = '919800000001'")).affected
      ).toBe(1);
      expect((await attempt("update public.contacts set external_id = '1'")).ok).toBe(false);
      expect((await attempt("update public.conversations set status = 'resolved', unread = 0")).affected).toBe(1);
      expect((await attempt("update public.conversations set last_preview = 'x'")).ok).toBe(false);
      expect(
        (
          await attempt(
            "insert into public.messages (conversation_id, direction, sender, status) select id, 'out', 'team', 'sent' from public.conversations"
          )
        ).ok
      ).toBe(false);
      expect((await attempt("update public.settings set away_on = true")).affected).toBe(0);
      expect(
        (
          await attempt(
            "insert into public.rules (channel, trigger, name, action) values ('whatsapp', 'message', 'R', 'text')"
          )
        ).ok
      ).toBe(false);
      expect((await attempt(`update public.staff set role = 'owner' where user_id = '${agent}'`)).affected).toBe(0);
      const stats = await attempt(
        `select status, total::int from public.campaign_stats(array['${campaign}'::uuid]) order by status`
      );
      expect(stats.rows).toEqual([
        { status: "pending", total: 1 },
        { status: "sent", total: 1 }
      ]);
    });
  });
});

describe("admin and owner", () => {
  it("admin changes settings and rules, not roles or tokens", async () => {
    await as("authenticated", admin, async () => {
      expect((await attempt("update public.settings set away_on = true")).affected).toBe(1);
      expect(
        (
          await attempt(
            "insert into public.rules (channel, trigger, name, action) values ('whatsapp', 'message', 'R', 'text')"
          )
        ).error
      ).toBe("");
      expect((await attempt(`update public.staff set role = 'owner' where user_id = '${admin}'`)).affected).toBe(0);
      expect((await attempt("select * from public.connection_secrets")).ok).toBe(false);
    });
  });
  it("owner changes roles", async () => {
    await as("authenticated", owner, async () => {
      expect((await attempt(`update public.staff set role = 'admin' where user_id = '${agent}'`)).affected).toBe(1);
    });
  });
});

describe("subscription", () => {
  it("starts as active, and only the server reads or changes it", async () => {
    const start = await as("service_role", null, () => attempt("select status, pay_url from public.subscription"));
    expect(start.rows).toEqual([{ status: "active", pay_url: "" }]);
    for (const userId of [owner, admin, agent]) {
      const read = await as("authenticated", userId, () => attempt("select status from public.subscription"));
      expect(read.ok).toBe(false);
      const change = await as("authenticated", userId, () =>
        attempt("update public.subscription set status = 'active', covered_until = '2099-01-01'")
      );
      expect(change.ok).toBe(false);
    }
    const anon = await as("anon", null, () => attempt("select status from public.subscription"));
    expect(anon.ok).toBe(false);
    const saved = await as("service_role", null, () =>
      attempt(
        "update public.subscription set status = 'overdue', covered_until = '2027-01-31', pauses_after = '2027-02-07', pay_url = 'https://console.example.com/pay/x?k=y'"
      )
    );
    expect(saved.affected).toBe(1);
    const bad = await as("service_role", null, () => attempt("update public.subscription set status = 'free forever'"));
    expect(bad.ok).toBe(false);
    const second = await as("service_role", null, () => attempt("insert into public.subscription (id) values (false)"));
    expect(second.ok).toBe(false);
  });
});

describe("schema", () => {
  it("has row-level security on every table and live updates for the inbox and comments", async () => {
    const unprotected = await attempt(
      "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity"
    );
    expect(unprotected.rows).toEqual([]);
    const live = await attempt(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1"
    );
    expect(live.rows.map((row) => row.tablename)).toEqual(["comments", "conversations", "messages"]);
  });
});
