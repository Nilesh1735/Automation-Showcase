import { describe, expect, it } from "vitest";
import { checkAddress } from "../scripts/check-live.mjs";

const answering = (...statuses: number[]) => {
  const left = [...statuses];
  return async () => new Response(JSON.stringify({ ok: false, problem: "scheduler" }), { status: left.shift() ?? 500 });
};

describe("the live check", () => {
  it("passes a site that answers, even when one try fails", async () => {
    expect((await checkAddress("https://x.test/", false, answering(200, 200, 200))).problem).toBe("");
    expect((await checkAddress("https://x.test/", false, answering(500, 200, 200))).problem).toBe("");
  });

  it("reports a site that is down, and what its health check says", async () => {
    expect((await checkAddress("https://x.test/", false, answering(500, 502, 503))).problem).toContain("answered 503");
    expect((await checkAddress("https://x.test/api/health", true, answering(503, 503, 503))).problem).toBe("answered 503 (scheduler)");
    const offline = async () => {
      throw new TypeError("fetch failed");
    };
    expect((await checkAddress("https://x.test/", false, offline)).problem).toBe("didn't answer");
  });

  it("waits for the health check to be deployed, but never excuses a page that asks for a sign-in", async () => {
    expect((await checkAddress("https://x.test/api/health", true, answering(401, 401, 401))).problem).toBe("");
    expect((await checkAddress("https://x.test/login", false, answering(401, 401, 401))).problem).toContain("answered 401");
  });
});
