import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answered } from "@/lib/answered";
import { allRows, listSteps, mustAnswer } from "@/lib/answers";
import { answerMs, databaseClient } from "@/lib/db/client";
import { isPublicPath } from "@/proxy";
import { checkLive, liveVersion } from "../scripts/deploy.mjs";

const directory = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/db/server", () => ({ directoryClient: () => directory }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("lists", () => {
  it("stops a page whose query failed, and only then", () => {
    expect(() => mustAnswer({ error: null }, undefined, null)).not.toThrow();
    expect(() => mustAnswer({ error: null }, { error: { message: "timed out" } })).toThrow("timed out");
  });

  it("reads a long list past 1,000 rows, and gives nothing rather than part of it", async () => {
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
  const stuck = databaseClient({ run: () => new Promise(() => undefined), call: () => new Promise(() => undefined) });

  it("gives up on a stuck database after ten seconds, or sooner when asked", async () => {
    vi.useFakeTimers();
    const asked = stuck
      .from("leads")
      .select("name")
      .then((answer) => answer);
    const sooner = stuck.rpc("last_run", {}, 3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await sooner).error?.message).toMatch(/in time/);
    await vi.advanceTimersByTimeAsync(answerMs - 3000);
    expect(await asked).toMatchObject({ data: null, error: { message: expect.stringMatching(/in time/) } });
  });

  it("turns a dropped connection into an error, never into an empty list", async () => {
    const lost = async () => {
      throw new Error("Network connection lost.");
    };
    const { data, error } = await databaseClient({ run: lost, call: lost }).from("leads").select("name");
    expect(data).toBeNull();
    expect(error?.message).toBe("Network connection lost.");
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
  const ask = async (data: string | null, error: { message: string } | null = null) => {
    directory.rpc.mockResolvedValueOnce({ data, error });
    const { GET } = await import("@/app/api/health/route");
    const answer = await GET();
    return [answer.status, await answer.json()];
  };

  it("is well while the database answers and the scheduler runs", async () => {
    expect(await ask(new Date().toISOString())).toEqual([200, { ok: true }]);
  });

  it("says when the scheduler has stopped or never ran, or the database is down", async () => {
    const old = new Date(Date.now() - 6 * 60_000).toISOString();
    expect(await ask(old)).toEqual([503, { ok: false, problem: "scheduler" }]);
    vi.resetModules();
    expect(await ask(null)).toEqual([503, { ok: false, problem: "scheduler" }]);
    vi.resetModules();
    expect(await ask(null, { message: "timed out" })).toEqual([503, { ok: false, problem: "database" }]);
  });
});

describe("who may ask", () => {
  it("opens the health check to everyone, and nothing beside it", () => {
    expect(isPublicPath("/api/health")).toBe(true);
    for (const path of ["/api/health/", "/api/healthy", "/api", "/leads"]) expect(isPublicPath(path), path).toBe(false);
  });

  it("opens Meta's addresses and files, whose handlers check signatures, and no page of the app", () => {
    for (const path of ["/api/webhooks/meta/bcdfghjkmn", "/api/files/x/uploads/a.jpg", "/password"])
      expect(isPublicPath(path), path).toBe(true);
    for (const path of ["/api/webhooks/meta/", "/api/webhooks/meta/a/b", "/api/media", "/api/live", "/team", "/"])
      expect(isPublicPath(path), path).toBe(false);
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
