import { afterEach, describe, expect, it, vi } from "vitest";
import { timedFetch } from "@/lib/supabase/fetch";
import { isPublicPath } from "@/proxy";

const { settings } = vi.hoisted(() => ({
  settings: { answer: { data: null, error: null } as { data: unknown; error: { message: string } | null } }
}));

vi.mock("@/lib/supabase/server", () => {
  const query = {
    select: () => query,
    eq: () => query,
    retry: () => query,
    abortSignal: () => query,
    maybeSingle: async () => settings.answer
  };
  return { serviceClient: () => ({ from: () => query }) };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("the health check", () => {
  const ask = async () => {
    const { GET } = await import("@/app/api/health/route");
    const answer = await GET();
    return [answer.status, await answer.json()];
  };

  it("says only whether the database answers", async () => {
    settings.answer = { data: { offer_percent: 20 }, error: null };
    expect(await ask()).toEqual([200, { ok: true }]);
    vi.resetModules();
    settings.answer = { data: null, error: { message: "timed out" } };
    expect(await ask()).toEqual([503, { ok: false, problem: "database" }]);
  });

  it("is open to everyone, and nothing beside it is", () => {
    expect(isPublicPath("/api/health")).toBe(true);
    for (const path of ["/api/health/", "/api/healthy", "/api", "/clients"])
      expect(isPublicPath(path), path).toBe(false);
  });
});

describe("the database's time limit", () => {
  it("gives up after 10 seconds, as an error supabase-js doesn't try again", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort(new DOMException("late", "TimeoutError")));
    vi.stubGlobal("fetch", async (_: unknown, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return new Response("[]");
    });
    await expect(timedFetch("https://x.supabase.co/rest/v1/clients")).rejects.toMatchObject({ name: "AbortError" });
    expect(timeout).toHaveBeenCalledWith(10_000);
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
