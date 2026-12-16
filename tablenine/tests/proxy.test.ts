import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/limiter", async (original) => ({
  ...(await original<typeof import("@/lib/limiter")>()),
  takeHits: vi.fn()
}));

const { takeHits } = await import("@/lib/limiter");
const { resetSigningKeys } = await import("@/lib/staff-session");
const { proxy, refuseServerAction } = await import("../src/proxy");

const url = "https://abcdefgh.supabase.co";
const name = "sb-abcdefgh-auth-token";
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function forgedSession(kid: string, expiresIn: number, signature = "c2ln") {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const token = `${unsigned(kid, exp)}.${signature}`;
  return `base64-${b64({ access_token: token, refresh_token: "abcdefghijkl", expires_at: exp })}`;
}

function unsigned(kid: string, exp: number) {
  const claims = { iss: `${url}/auth/v1`, sub: "8f14e45f-ceea-4e7a-9d3b-2c5f2b1e0a11", exp, role: "authenticated" };
  return `${b64({ alg: "ES256", kid, typ: "JWT" })}.${b64(claims)}`;
}

async function realSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const signed = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new TextEncoder().encode(unsigned("real-key", exp))
  );
  return forgedSession("real-key", 3600, Buffer.from(signed).toString("base64url"));
}

const fetchMock = vi.fn();
const request = (path: string, cookie?: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://tablenine.test${path}`, {
    method: init.method ?? "GET",
    headers: {
      host: "tablenine.test",
      "cf-connecting-ip": "203.0.113.9",
      ...(cookie ? { cookie: `${name}=${cookie}` } : {}),
      ...init.headers
    }
  });
const authCalls = () => fetchMock.mock.calls.filter(([target]) => String(target).includes("/auth/v1/"));

const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
  "sign",
  "verify"
]);
const realKey = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "real-key", alg: "ES256" };

beforeEach(() => {
  resetSigningKeys();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ keys: [realKey] })));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pk");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sk");
  vi.mocked(takeHits).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("proxy on staff pages", () => {
  it("sends a visitor without a session to sign in, with no call to Supabase", async () => {
    const response = await proxy(request("/admin/orders"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://tablenine.test/admin/login");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores and clears a junk session cookie, with no call to Supabase", async () => {
    const response = await proxy(request("/admin/orders", "garbage"));
    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie")).toMatch(new RegExp(`${name}=;`));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(takeHits).not.toHaveBeenCalled();
  });

  it("never asks Auth about a forged unexpired session, and fetches the key set at most once", async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await proxy(request("/admin/orders", forgedSession(`made-up-${index}`, 3600)));
      expect(response.status).toBe(307);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${url}/auth/v1/.well-known/jwks.json`);
  });

  it("refuses a session with a real key id but a bad signature, without asking Auth", async () => {
    const response = await proxy(request("/admin/orders", forgedSession("real-key", 3600)));
    expect(response.status).toBe(307);
    expect(authCalls().filter(([target]) => !String(target).endsWith("jwks.json"))).toHaveLength(0);
  });

  it("lets a real session through, checked locally with no call to Auth", async () => {
    const response = await proxy(request("/admin/orders", await realSession()));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(authCalls().filter(([target]) => !String(target).endsWith("jwks.json"))).toHaveLength(0);
  });

  it("asks the refresh limit before refreshing, and refreshes nothing when it says no", async () => {
    vi.mocked(takeHits).mockResolvedValue({ ok: false, scope: "network", retryAfterSeconds: 60 });
    const response = await proxy(request("/admin/orders", forgedSession("real-key", -60)));
    expect(response.status).toBe(307);
    expect(takeHits).toHaveBeenCalledWith(expect.anything(), "refresh", expect.any(Array));
    expect(authCalls()).toHaveLength(0);
  });

  it("makes no Auth call at all on the sign-in page", async () => {
    const response = await proxy(request("/admin/login", forgedSession("made-up", -60)));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(takeHits).not.toHaveBeenCalled();
  });

  it("leaves guest pages alone", async () => {
    const response = await proxy(request("/t/de3000000000000000000002", "garbage"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("'nonce-");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows Turnstile in the policy only when both keys are set", async () => {
    const without = await proxy(request("/t/de3000000000000000000002"));
    expect(without.headers.get("content-security-policy")).not.toContain("challenges.cloudflare.com");
    vi.stubEnv("TURNSTILE_SITE_KEY", "site");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret");
    const withKeys = await proxy(request("/t/de3000000000000000000002"));
    expect(withKeys.headers.get("content-security-policy")).toContain("challenges.cloudflare.com");
  });
});

describe("refuseServerAction", () => {
  const action = (headers: Record<string, string>) =>
    new Request("https://tablenine.test/t/x", {
      method: "POST",
      headers: { host: "tablenine.test", "next-action": "abc", ...headers }
    });

  it("answers a cross-site action call with 403, not a server error", () => {
    expect(refuseServerAction(action({ origin: "https://evil.example" }))?.status).toBe(403);
    expect(refuseServerAction(action({ origin: "null" }))?.status).toBe(403);
  });

  it("refuses an oversized action body with 413", () => {
    expect(refuseServerAction(action({ origin: "https://tablenine.test", "content-length": "70000" }))?.status).toBe(
      413
    );
  });

  it("lets same-site calls, calls without an Origin, and other requests through", () => {
    expect(refuseServerAction(action({ origin: "https://tablenine.test", "content-length": "900" }))).toBeNull();
    expect(refuseServerAction(action({}))).toBeNull();
    expect(refuseServerAction(new Request("https://tablenine.test/", { method: "POST" }))).toBeNull();
  });
});
