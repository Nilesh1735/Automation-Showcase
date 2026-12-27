import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answered } from "@/lib/answered";
import { allRows, listSteps, mustAnswer } from "@/lib/answers";
import { timedFetch } from "@/lib/supabase/fetch";
import { isPublicPath } from "@/proxy";
import { checkLive, liveVersion } from "../scripts/deploy.mjs";
import { memoryDatabase } from "./support/tables";

const { state } = vi.hoisted(() => ({ state: {} as { from?: unknown } }));
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => state.from }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("lists", () => {
  it("stops a page whose query failed, and only then", () => {
    expect(() => mustAnswer({ error: null }, undefined, null)).not.toThrow();
    expect(() => mustAnswer({ error: null }, { error: { message: "timed out" } })).toThrow("timed out");
  });

  it("reads a long list past Supabase's 1,000 rows, and gives nothing rather than part of it", async () => {
    const rows = Array.from({ length: 2300 }, (_, index) => index);
    const read = async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null });
    expect(await allRows(read, 10)).toEqual(rows);
    expect(await allRows(read, 2)).toHaveLength(2000);
    const failing = async (from: number, to: number) =>
      from === 0 ? read(from, to) : { data: null, error: { message: "timed out" } };
    expect(await allRows(failing, 10)).toBeNull();
  });

  it("shows 1 to the most steps, whatever the address says", () => {
    expect(["", "0", "-3", "2.5", "x", "3", "99"].map((value) => listSteps(value, 10))).toEqual([1, 1, 1, 1, 1, 3, 10]);
  });
});

describe("time limits", () => {
  const never = () =>
    vi.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })
    );

  it("gives up on a stuck database, as an error supabase-js doesn't try again", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("late", "TimeoutError")));
    vi.stubGlobal("fetch", async (_: unknown, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return new Response("[]");
    });
    await expect(timedFetch("https://x.supabase.co/rest/v1/leads")).rejects.toMatchObject({ name: "AbortError" });
    vi.restoreAllMocks();
  });

  it("allows files longer than queries, and keeps the caller's own limit", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", async () => new Response("[]"));
    await timedFetch("https://x.supabase.co/rest/v1/leads");
    await timedFetch(new URL("https://x.supabase.co/storage/v1/object/media/a.jpg"));
    expect(timeout.mock.calls.map(([limit]) => limit)).toEqual([10_000, 60_000]);
    timeout.mockRestore();
    vi.stubGlobal("fetch", never());
    const caller = new AbortController();
    const asked = timedFetch("https://x.supabase.co/rest/v1/leads", { signal: caller.signal });
    caller.abort(new Error("the page closed"));
    await expect(asked).rejects.toThrow("the page closed");
  });
});

describe("a form's answer", () => {
  it("turns a dropped connection into words, and lets Next.js move people to another page", async () => {
    const form = new FormData();
    expect(await answered(async () => ({ error: "", done: "Saved." }))({ error: "" }, form)).toMatchObject({
      done: "Saved."
    });
    const lost = answered(async () => {
      throw new TypeError("Failed to fetch");
    }, "No answer.");
    expect(await lost({ error: "" }, form)).toMatchObject({ error: "No answer." });
    const { redirect } = await import("next/navigation");
    await expect(answered(async () => redirect("/login"))({ error: "" }, form)).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("the health check", () => {
  beforeEach(() => vi.resetModules());
  const ask = async (settings: Record<string, unknown>[] | null) => {
    const memory = memoryDatabase();
    if (settings) memory.state.tables.settings = settings;
    else memory.state.down.add("settings");
    state.from = memory.client;
    const { GET } = await import("@/app/api/health/route");
    const answer = await GET();
    return [answer.status, await answer.json()];
  };

  it("is well while the database answers and the scheduler runs", async () => {
    expect(await ask([{ id: true, last_tick_at: new Date().toISOString() }])).toEqual([200, { ok: true }]);
  });

  it("says when the scheduler has stopped or never ran, or the database is down", async () => {
    const old = new Date(Date.now() - 6 * 60_000).toISOString();
    expect(await ask([{ id: true, last_tick_at: old }])).toEqual([503, { ok: false, problem: "scheduler" }]);
    vi.resetModules();
    expect(await ask([{ id: true, last_tick_at: null }])).toEqual([503, { ok: false, problem: "scheduler" }]);
    vi.resetModules();
    expect(await ask(null)).toEqual([503, { ok: false, problem: "database" }]);
  });
});

describe("who may ask", () => {
  it("opens the health check to everyone, and nothing beside it", () => {
    expect(isPublicPath("/api/health")).toBe(true);
    for (const path of ["/api/health/", "/api/healthy", "/api", "/leads"]) expect(isPublicPath(path), path).toBe(false);
  });
});

describe("a deploy", () => {
  const id = "0b6f8a9e-3c1d-4f6a-9b2e-7d5c4a3b2a10";

  it("knows the version to go back to", () => {
    expect(liveVersion(JSON.stringify({ versions: [{ version_id: id, percentage: 100 }] }))).toBe(id);
    expect(liveVersion(JSON.stringify({ versions: [{ version_id: "x; rm", percentage: 100 }] }))).toBe("");
    expect(liveVersion(JSON.stringify({ versions: [{ version_id: id, percentage: 50 }, {}] }))).toBe("");
    expect(liveVersion("not signed in")).toBe("");
  });

  it("passes only after three good answers in a row", async () => {
    const answers = [200, 503, 200, 200, 200, 200, 200, 200];
    const fetcher = vi.fn(async () => new Response(null, { status: answers.shift() ?? 500 }));
    expect(await checkLive("https://x.test", { fetcher, tries: 5, gapMs: 0 })).toBe("");
    const down = async () => new Response(null, { status: 503 });
    expect(await checkLive("https://x.test", { fetcher: down, tries: 3, gapMs: 0 })).toBe("/login answered 503");
  });
});

describe("the sign-in cookie", () => {
  it("travels over https only on a live copy", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await import("@/lib/supabase/cookies")).cookieOptions.secure).toBe(true);
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "development");
    expect((await import("@/lib/supabase/cookies")).cookieOptions.secure).toBe(false);
    vi.unstubAllEnvs();
  });
});
