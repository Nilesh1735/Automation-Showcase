import { beforeAll, describe, expect, it } from "vitest";
import type { Result } from "@/lib/db/client";
import { Engine, type Row } from "@/lib/db/engine";
import { localSql } from "@/lib/db/local";
import { schema } from "@/lib/db/schema";
import { admin, agent, owner, testWorkspace } from "./support/workspace";

const campaign = "20000000-0000-4000-8000-000000000001";
const template = "10000000-0000-4000-8000-000000000001";
const db = testWorkspace();
const { server } = db;

/** The changed rows' number, or the error's code. */
const outcome = ({ data, error }: { data: unknown[] | null; error: { code: string } | null }) =>
  error ? error.code : (data?.length ?? 0);
const refused = "42501";

beforeAll(async () => {
  await server.from("connection_secrets").insert({ kind: "whatsapp", sealed: "v1.x.y" });
});

describe("server helpers", () => {
  it("keeps one contact and one chat per person, without wiping a saved name", async () => {
    const ensure = async (name: string, username: string) =>
      (
        await server.rpc("ensure_conversation", {
          p_channel: "whatsapp",
          p_external_id: "919800000001",
          p_name: name,
          p_username: username
        })
      ).data[0];
    const first = await ensure("Customer 1", "");
    expect(first.created).toBe(true);
    const again = await ensure("", "cust1");
    expect(again).toMatchObject({ created: false, conversation_id: first.conversation_id });
    const contact = await server.from("contacts").select("name, username").eq("external_id", "919800000001").single();
    expect(contact.data).toEqual({ name: "Customer 1", username: "cust1" });

    const bump = (fromCustomer: boolean, at: string, text: string) =>
      server.rpc("bump_conversation", {
        p_conversation: first.conversation_id,
        p_from_customer: fromCustomer,
        p_at: at,
        p_preview: text
      });
    const chat = async () =>
      (
        await server
          .from("conversations")
          .select("unread, status, last_preview, last_message_at, last_customer_at")
          .eq("id", first.conversation_id)
          .single()
      ).data;
    await server.from("conversations").update({ status: "resolved" }).eq("id", first.conversation_id);
    expect((await bump(true, "2030-01-01T10:00:00.000Z", "Hello")).error).toBeNull();
    expect(await chat()).toMatchObject({ unread: 1, status: "open", last_preview: "Hello" });
    // A late delivery of an older message counts, but doesn't move the chat back in time.
    await bump(true, "2030-01-01T09:00:00+00:00", "Earlier");
    expect(await chat()).toEqual({
      unread: 2,
      status: "open",
      last_preview: "Hello",
      last_message_at: "2030-01-01T10:00:00.000Z",
      last_customer_at: "2030-01-01T10:00:00.000Z"
    });
  });

  it("saves templates with Meta's name rules, and counts campaign recipients", async () => {
    const made = await server
      .from("templates")
      .insert({ id: template, name: "order_update", language: "en_US", category: "UTILITY", status: "APPROVED" });
    expect(made.error).toBeNull();
    const add = (values: object) => server.from("templates").insert({ language: "en", category: "UTILITY", ...values });
    expect((await add({ name: "Bad Name" })).error?.code).toBe("23514");
    expect((await add({ name: "fine", language: "english" })).error?.code).toBe("23514");
    expect((await add({ name: "fine", category: "OTHER" })).error?.code).toBe("23514");
    expect(
      (await server.from("campaigns").insert({ id: campaign, name: "Test", template_id: template })).error
    ).toBeNull();
    const people = server.from("campaign_recipients").insert([
      { campaign_id: campaign, phone: "919800000001", status: "sent" },
      { campaign_id: campaign, phone: "919800000002", status: "pending" }
    ]);
    expect((await people).error).toBeNull();
    // One wrong number and none of the list is saved.
    const list = await server.from("campaign_recipients").insert([
      { campaign_id: campaign, phone: "919800000003" },
      { campaign_id: campaign, phone: "12" }
    ]);
    expect(list.error?.code).toBe("23514");
    expect((await server.from("campaign_recipients").select("id", { count: "exact", head: true })).count).toBe(2);
    // A template in use can't be deleted.
    expect((await server.from("templates").delete().eq("id", template)).error?.code).toBe("23503");
  });

  it("starts with one row each of settings, the subscription and four connections", async () => {
    expect(
      (await server.from("settings").update({ last_webhook_at: new Date() }).eq("id", true).select("id")).data
    ).toEqual([{ id: true }]);
    expect((await server.from("settings").insert({ id: true })).error?.code).toBe("23505");
    const { data } = await server.from("settings").select("away_on, away_hours, lead_stage_names").single();
    expect(data?.away_on).toBe(false);
    expect(data?.away_hours).toHaveLength(7);
    expect(data?.lead_stage_names.won).toBe("Won");
    const sub = await server.from("subscription").select("status, pay_url").maybeSingle();
    expect(sub.data).toEqual({ status: "active", pay_url: "" });
    expect((await server.from("subscription").update({ status: "free forever" }).eq("id", true)).error?.code).toBe(
      "23514"
    );
    expect((await server.from("subscription").update({ pay_url: "javascript:x" }).eq("id", true)).error?.code).toBe(
      "23514"
    );
    expect((await server.from("connections").select("kind")).data).toHaveLength(4);
  });
});

describe("collab posts", () => {
  it("takes up to three collaborators on Instagram photos, reels and carousels only", async () => {
    const post = async (channel: string, kind: string, collaborators: string[], paid = false) =>
      (await server.from("posts").insert({ channel, kind, collaborators, paid_partnership: paid })).error?.code ??
      "saved";
    expect(await post("instagram", "photo", ["one", "two", "three"])).toBe("saved");
    expect(await post("instagram", "photo", ["one", "two", "three", "four"])).toBe("23514");
    expect(await post("instagram", "story", ["one"])).toBe("23514");
    expect(await post("facebook", "photo", ["one"])).toBe("23514");
    expect(await post("facebook", "text", [])).toBe("saved");
    expect(await post("facebook", "photo", [], true)).toBe("23514");
  });
});

describe("who may do what", () => {
  const everyTable = Object.keys(schema.tables);

  it("signed out: reads nothing, changes nothing and calls no helpers", async () => {
    for (const table of everyTable) {
      expect((await db.nobody.from(table).select("*").limit(1)).error?.code, table).toBe(refused);
      expect((await db.nobody.from(table).insert({})).error?.code, table).toBe(refused);
      expect(
        (
          await db.nobody
            .from(table)
            .delete()
            .eq(schema.tables[table]?.key ?? "", 1)
        ).error,
        table
      ).not.toBeNull();
    }
    for (const name of Object.keys(schema.functions))
      expect((await db.nobody.rpc(name, {})).error?.code, name).toBe(refused);
  });

  it("nobody on the team, not even the owner, reads sign-ins, tokens or the subscription", async () => {
    for (const person of [db.owner, db.admin, db.agent]) {
      for (const table of ["accounts", "sessions", "links", "connection_secrets", "subscription"]) {
        expect((await person.from(table).select("*")).error?.code, table).toBe(refused);
        expect((await person.from(table).update({ created_at: new Date() }).eq("id", 1)).error, table).not.toBeNull();
      }
      const free = await person.from("subscription").update({ covered_until: "2099-01-01" }).eq("id", true);
      expect(free.error?.code).toBe(refused);
      for (const name of [
        "ensure_conversation",
        "bump_conversation",
        "capture_lead",
        "add_account",
        "make_link",
        "remove_account"
      ])
        expect((await person.rpc(name, {})).error?.code, name).toBe(refused);
    }
  });

  it("agents work chats but can't touch settings, rules or roles", async () => {
    const { agent: me } = db;
    expect((await me.from("connections").select("kind")).data).toHaveLength(4);
    const contact = me.from("contacts").update({ is_lead: true }).eq("external_id", "919800000001").select("id");
    expect(outcome(await contact)).toBe(1);
    expect(outcome(await me.from("contacts").update({ external_id: "1" }).eq("is_lead", true).select("id"))).toBe(
      refused
    );
    const chat = me
      .from("conversations")
      .update({ status: "resolved", unread: 0 })
      .eq("channel", "whatsapp")
      .select("id");
    expect(outcome(await chat)).toBe(1);
    const preview = me.from("conversations").update({ last_preview: "x" }).eq("channel", "whatsapp").select("id");
    expect(outcome(await preview)).toBe(refused);
    expect((await me.from("messages").insert({ direction: "out" })).error?.code).toBe(refused);
    expect(outcome(await me.from("settings").update({ away_on: true }).eq("id", true).select("id"))).toBe(0);
    const rule = { channel: "whatsapp", trigger: "message", name: "R", action: "text" };
    expect((await me.from("rules").insert(rule)).error?.code).toBe(refused);
    expect(outcome(await me.from("staff").update({ role: "owner" }).eq("user_id", agent).select("role"))).toBe(0);
    expect((await me.from("staff").insert({ user_id: agent, name: "Me", role: "owner" })).error?.code).toBe(refused);
    expect(outcome(await me.from("staff").delete().eq("user_id", owner).select("name"))).toBe(0);
    const { data: stats } = await me.rpc("campaign_stats", { p_ids: [campaign] });
    expect(stats).toEqual([
      { campaign_id: campaign, status: "pending", total: 1 },
      { campaign_id: campaign, status: "sent", total: 1 }
    ]);
  });

  it("admins change settings and rules, not roles; owners change roles", async () => {
    expect(outcome(await db.admin.from("settings").update({ away_on: true }).eq("id", true).select("id"))).toBe(1);
    const rule = {
      channel: "whatsapp",
      trigger: "message",
      name: "R",
      action: "text",
      keywords: ["price", "how, much"]
    };
    const made = await db.admin.from("rules").insert(rule).select("keywords, active, followers_only").single();
    expect(made.data).toEqual({ keywords: ["price", "how, much"], active: true, followers_only: false });
    const role = (person: typeof db.admin, id: string) =>
      person.from("staff").update({ role: "admin" }).eq("user_id", id).select("role");
    expect(outcome(await role(db.admin, admin))).toBe(0);
    expect(outcome(await role(db.owner, agent))).toBe(1);
    await db.owner.from("staff").update({ role: "agent" }).eq("user_id", agent);
  });
});

describe("queries", () => {
  const names = async (request: PromiseLike<Result<Row[]>>) => {
    const { data, error } = await request;
    expect(error).toBeNull();
    return (data ?? []).map((row) => row.name);
  };
  beforeAll(async () => {
    const people = [
      ["919811110001", "Asha", "asha_k", "2027-02-01"],
      ["919811110002", "beena", "", null],
      ["919811110003", "Çelik", "", "2027-01-01"],
      ["919811110004", "रवि कुमार शर्मा गुप्ता वर्मा", "", null]
    ] as const;
    for (const [phone, name, username, day] of people) {
      const { data } = await server.rpc("capture_lead", { p_lead: { source: "manual", phone, name, detail: "Q" } });
      await server.from("leads").update({ username, follow_up_on: day, need: "query test" }).eq("id", data.id);
    }
  });
  const list = () => server.from("leads").select("name").eq("need", "query test");

  it("sorts text without regard to capitals, and empty dates last or first", async () => {
    expect((await names(list().order("name"))).slice(0, 2)).toEqual(["Asha", "beena"]);
    expect((await names(list().order("follow_up_on").order("name"))).slice(0, 3)).toEqual(["Çelik", "Asha", "beena"]);
    const latest = list().order("follow_up_on", { ascending: false }).order("name");
    expect((await names(latest)).slice(2)).toEqual(["Asha", "Çelik"]);
    expect(await names(list().order("follow_up_on", { ascending: false, nullsFirst: false }).limit(1))).toEqual([
      "Asha"
    ]);
  });

  it("searches like the pages do, also in long Hindi text, and takes a quote or a % as itself", async () => {
    const search = (text: string) => names(list().or(`name.ilike.%${text}%,username.ilike.%${text}%`));
    expect(await search("ASHA")).toEqual(["Asha"]);
    expect(await search("a_k")).toEqual(["Asha"]);
    expect(await search("aXk")).toEqual([]);
    expect(await search("कुमार शर्मा गुप्ता वर्मा")).toHaveLength(1);
    expect(await search("' or 1=1 --")).toEqual([]);
    expect(await names(list().like("name", "Ash%"))).toEqual(["Asha"]);
    expect(await names(list().like("name", "ash%"))).toEqual([]);
    expect(await names(list().ilike("name", "%100\\%%"))).toEqual([]);
  });

  it("filters on empty, not empty, lists of any length and grouped conditions", async () => {
    expect(await names(list().is("follow_up_on", null).order("name"))).toContain("beena");
    expect(await names(list().not("follow_up_on", "is", null).order("name"))).toEqual(["Asha", "Çelik"]);
    const many = [...Array.from({ length: 4000 }, (_, index) => `x${index}`), "Asha"];
    expect(await names(list().in("name", many))).toEqual(["Asha"]);
    expect(await names(list().in("name", []))).toEqual([]);
    const grouped = list().or(
      "and(name.eq.Asha,follow_up_on.lte.2027-01-15),and(name.eq.Çelik,follow_up_on.not.is.null)"
    );
    expect(await names(grouped)).toEqual(["Çelik"]);
  });

  it("pages and counts", async () => {
    const { data, count } = await server
      .from("leads")
      .select("name", { count: "exact" })
      .eq("need", "query test")
      .order("name")
      .range(1, 2);
    expect(data).toHaveLength(2);
    expect(count).toBe(4);
    const change = await server
      .from("leads")
      .update({ need: "query test" }, { count: "exact" })
      .eq("need", "query test");
    expect(change).toMatchObject({ data: null, count: 4 });
  });

  it("brings linked rows with it, one level or two, and filters by them", async () => {
    const chat = await server
      .from("conversations")
      .select("id, contacts!inner(name)")
      .eq("channel", "whatsapp")
      .or("name.ilike.%customer%", { referencedTable: "contacts" })
      .single();
    expect(chat.data?.contacts).toEqual({ name: "Customer 1" });
    const none = server.from("conversations").select("id, contacts!inner(name)");
    expect((await none.or("name.ilike.%nobody%", { referencedTable: "contacts" })).data).toEqual([]);
    await server
      .from("messages")
      .insert({ conversation_id: chat.data?.id, direction: "in", sender: "customer", status: "received" });
    const message = await server.from("messages").select("body, conversations(status, contacts(name))").single();
    expect(message.data).toEqual({ body: "", conversations: { status: "resolved", contacts: { name: "Customer 1" } } });
    await server.from("lead_links").insert({ name: "Bio", code: "ABCD2", message: "Hi" });
    expect((await server.from("lead_links").select("name, leads(count)").single()).data).toEqual({
      name: "Bio",
      leads: [{ count: 0 }]
    });
  });

  it("updates or keeps a row that is already there, without changing its id", async () => {
    const save = (status: string, more = {}) =>
      server
        .from("templates")
        .upsert(
          { name: "order_update", language: "en_US", category: "UTILITY", status },
          { onConflict: "name,language", ...more }
        )
        .select("id, status");
    expect((await save("REJECTED")).data).toEqual([{ id: template, status: "REJECTED" }]);
    expect((await save("PENDING", { ignoreDuplicates: true })).data).toEqual([]);
    expect((await server.from("templates").select("status").single()).data).toEqual({ status: "REJECTED" });
  });

  it("answers with the codes the app looks for, and never runs what it can't read", async () => {
    const { from } = server;
    expect((await from("contacts").insert({ channel: "whatsapp", external_id: "919800000001" })).error?.code).toBe(
      "23505"
    );
    expect((await from("leads").select("name").single()).error?.code).toBe("PGRST116");
    expect((await from("leads").select("name").eq("id", template).maybeSingle()).data).toBeNull();
    expect((await from("leads").select("nme")).error?.code).toBe("42703");
    expect((await from("leads").select('name" from accounts --')).error?.code).toBe("PGRST100");
    expect((await from('leads" where 1=1 --').select("name")).error?.code).toBe("PGRST205");
    expect((await from("leads").select("name").order("name; drop table leads")).error?.code).toBe("42703");
    expect((await from("leads").select("name").eq("id", "not-an-id")).error?.code).toBe("22P02");
    expect((await from("leads").select("name").eq("id", undefined)).error?.code).toBe("22P02");
    expect((await from("leads").delete()).error?.code).toBe("21000");
  });
});

describe("schema", () => {
  it("describes every column the database has, and says which can be empty", () => {
    const { sql } = db.engine;
    const found = sql
      .all(
        "select name from sqlite_schema where type = 'table' and name not like 'sqlite_%' and name <> 'schema_steps'"
      )
      .map((row) => row.name as string);
    expect(found.sort()).toEqual(Object.keys(schema.tables).sort());
    for (const table of found) {
      const columns = sql.all(`select name, "notnull" as required, pk from pragma_table_info('${table}')`);
      const described = schema.tables[table]?.columns ?? {};
      expect(columns.map((row) => row.name).sort(), table).toEqual(Object.keys(described).sort());
      for (const column of columns)
        expect(described[column.name]?.endsWith("?"), `${table}.${column.name}`).toBe(!column.required && !column.pk);
      const links = sql.all(`select "from" as name, "table" as target from pragma_foreign_key_list('${table}')`);
      for (const { from, column, to } of schema.relations)
        if (from === table) expect(links, `${from}.${column}`).toContainEqual({ name: column, target: to });
    }
  });

  it("applies each step once, and none of a step that fails", () => {
    const sql = localSql();
    const two = {
      ...schema,
      migrations: [...schema.migrations, "create table extra (id integer primary key) strict;"]
    };
    new Engine(sql, schema).migrate();
    new Engine(sql, two).migrate();
    new Engine(sql, two).migrate();
    expect(sql.all("select step from schema_steps order by step").map((row) => row.step)).toEqual([1, 2]);
    const broken = { ...two, migrations: [...two.migrations, "create table half (id integer) strict; nonsense;"] };
    expect(() => new Engine(sql, broken).migrate()).toThrow();
    expect(sql.all("select name from sqlite_schema where name = 'half'")).toEqual([]);
  });

  it("tells open screens about the inbox and comments only", async () => {
    const change = (table: string, values: object) =>
      db.engine.run({ table, action: "update", values, filters: [], order: [] }, { kind: "server" }).changed;
    expect(change("conversations", { unread: 0 })).toEqual(["conversations"]);
    expect(change("settings", { away_on: false })).toEqual([]);
  });
});
