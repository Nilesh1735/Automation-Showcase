import { describe, expect, it } from "vitest";
import { databaseClient } from "@/lib/db/client";
import { directorySchema, workspacePattern } from "@/lib/db/directory";
import { Engine } from "@/lib/db/engine";
import { localSql } from "@/lib/db/local";

const clock = { at: null as Date | null };
const engine = new Engine(localSql(), directorySchema, () => clock.at ?? new Date());
engine.migrate();
const directory = databaseClient({
  run: async (query) => engine.run(query, { kind: "server" }),
  call: async (name, args) => engine.call(name, args, { kind: "server" })
});
const ask = async (name: string, args = {}) => {
  const { data, error } = await directory.rpc(name, args);
  expect(error).toBeNull();
  return data;
};

describe("the directory", () => {
  it("gives each business an id nobody can guess, and each email one business", async () => {
    const one = await ask("add_workspace", { email: "One@Example.com" });
    const two = await ask("add_workspace", { email: "two@example.com" });
    expect(one).toMatch(workspacePattern);
    expect(two).not.toBe(one);
    expect((await ask("list_workspaces")).sort()).toEqual([one, two].sort());
    expect(await ask("add_workspace", { email: "one@example.com" })).toBeNull();
    expect(await ask("find_login", { email: "ONE@example.com" })).toBe(one);
    expect(await ask("find_login", { email: "nobody@example.com" })).toBeNull();

    expect(await ask("claim_login", { email: "team@example.com", workspace: one })).toBe(true);
    expect(await ask("claim_login", { email: "team@example.com", workspace: one })).toBe(true);
    expect(await ask("claim_login", { email: "team@example.com", workspace: two })).toBe(false);
    // Only its own business can free an email.
    expect(await ask("release_login", { email: "team@example.com", workspace: two })).toBe(false);
    expect(await ask("release_login", { email: "team@example.com", workspace: one })).toBe(true);
    expect(await ask("claim_login", { email: "team@example.com", workspace: two })).toBe(true);

    await ask("remove_workspace", { workspace: two });
    expect(await ask("find_login", { email: "team@example.com" })).toBeNull();
    expect(await ask("list_workspaces")).toEqual([one]);
  });

  it("knows when the scheduler last ran", async () => {
    expect(await ask("last_run")).toBeNull();
    clock.at = new Date("2030-01-01T00:00:00Z");
    await ask("note_run");
    expect(await ask("last_run")).toBe("2030-01-01T00:00:00.000Z");
    clock.at = null;
  });

  it("limits sign-in tries per network, and gives places back", async () => {
    const take = (visitor: string, perMinute: number, perHour = 50) =>
      ask("visitor_take", {
        hit_kind: "sign_in",
        checks: [{ visitor: visitor.repeat(64), per_minute: perMinute, per_hour: perHour, scope: "network" }]
      });
    clock.at = new Date("2030-01-01T00:00:00Z");
    const first = await take("a", 1);
    expect(first).toMatchObject({ ok: true });
    clock.at = new Date("2030-01-01T00:00:20Z");
    expect(await take("a", 1)).toEqual({ ok: false, scope: "network", retry_after: 40 });
    expect(await take("b", 1)).toMatchObject({ ok: true });
    await ask("visitor_release", { hit_ids: first.ids });
    expect(await take("a", 1)).toMatchObject({ ok: true });
    clock.at = new Date("2030-01-01T00:01:30Z");
    expect(await take("a", 1, 1)).toMatchObject({ ok: false, retry_after: 3530 });
    clock.at = null;
    for (const args of [
      { hit_kind: "other", checks: [] },
      { hit_kind: "sign_in", checks: [{ visitor: "z" }] }
    ])
      expect((await directory.rpc("visitor_take", args)).error?.code).toBe("P0001");
  });

  it("tells a signed-in person nothing", async () => {
    const staff = { kind: "staff" as const, userId: "00000000-0000-4000-8000-000000000001", role: "owner" };
    expect(engine.call("list_workspaces", {}, staff).error?.code).toBe("42501");
    const read = { table: "logins", action: "select" as const, columns: "*", filters: [], order: [] };
    expect(engine.run(read, staff).error?.code).toBe("42501");
  });
});
