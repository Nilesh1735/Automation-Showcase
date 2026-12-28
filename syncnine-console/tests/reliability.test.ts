import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicPath } from "@/proxy";

const { settings } = vi.hoisted(() => ({
  settings: { answer: { data: null, error: null } as { data: unknown; error: { code: string } | null } }
}));

vi.mock("@/lib/db/server", () => {
  const query = { select: () => query, maybeSingle: async () => settings.answer };
  return { serviceClient: () => ({ from: () => query }) };
});

afterEach(() => vi.resetModules());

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
    settings.answer = { data: null, error: { code: "" } };
    expect(await ask()).toEqual([503, { ok: false, problem: "database" }]);
  });

  it("is open to everyone, and nothing beside it is", () => {
    for (const path of ["/api/health", "/api/licence", "/api/studio", "/login", "/password"])
      expect(isPublicPath(path), path).toBe(true);
    for (const path of ["/api/health/", "/api/healthy", "/api", "/clients", "/", "/pay", "/pay/x"])
      expect(isPublicPath(path), path).toBe(false);
  });
});
