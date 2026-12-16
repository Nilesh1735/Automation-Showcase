import { beforeEach, describe, expect, it, vi } from "vitest";
import { readStaffSession, resetSigningKeys, sessionCookieName, signingKeysFor } from "@/lib/staff-session";

const url = "https://abcdefgh.supabase.co";
const name = "sb-abcdefgh-auth-token";
const now = 1_800_000_000_000;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function sessionCookie({
  alg = "ES256",
  kid = "key-1",
  expiresIn = 3600,
  iss = `${url}/auth/v1`,
  refresh = "abcdefghijkl"
}: {
  alg?: string;
  kid?: string;
  expiresIn?: number;
  iss?: string;
  refresh?: string;
} = {}) {
  const exp = Math.floor(now / 1000) + expiresIn;
  const token = `${b64({ alg, kid, typ: "JWT" })}.${b64({ iss, sub: "8f14e45f-ceea-4e7a-9d3b-2c5f2b1e0a11", exp })}.c2ln`;
  return `base64-${b64({ access_token: token, refresh_token: refresh, expires_at: exp, token_type: "bearer" })}`;
}

const read = (cookies: { name: string; value: string }[]) => readStaffSession(cookies, url, now);

describe("readStaffSession", () => {
  it("names the cookie the way supabase-js does", () => {
    expect(sessionCookieName(url)).toBe(name);
  });

  it("sees no session without the cookie", () => {
    expect(read([{ name: "tn_browser", value: "x" }])).toEqual({ state: "none", cookies: [] });
  });

  it("treats anything that isn't a session this project could issue as junk", () => {
    for (const value of [
      "garbage",
      "base64-!!!",
      `base64-${b64({ access_token: "a.b.c", refresh_token: "abcdefghijkl", expires_at: 1 })}`,
      `base64-${b64({ access_token: 1 })}`,
      sessionCookie({ alg: "HS256" }),
      sessionCookie({ iss: "https://evil.example/" }),
      sessionCookie({ refresh: "short" }),
      sessionCookie({ refresh: "has spaces in it" }),
      "x".repeat(40_000)
    ]) {
      expect(read([{ name, value }]).state).toBe("junk");
    }
  });

  it("tells an unexpired session from one that needs refreshing", () => {
    expect(read([{ name, value: sessionCookie() }])).toEqual({ state: "fresh", cookies: [name], kid: "key-1" });
    expect(read([{ name, value: sessionCookie({ expiresIn: 60 }) }]).state).toBe("stale");
    expect(read([{ name, value: sessionCookie({ expiresIn: -3600 }) }]).state).toBe("stale");
  });

  it("joins a session split into chunks, and reads a plain JSON cookie", () => {
    const value = sessionCookie();
    const chunks = [
      { name: `${name}.0`, value: value.slice(0, 100) },
      { name: `${name}.1`, value: value.slice(100) }
    ];
    expect(read(chunks)).toMatchObject({ state: "fresh", cookies: [`${name}.0`, `${name}.1`] });
    const plain = Buffer.from(value.slice(7), "base64url").toString();
    expect(read([{ name, value: plain }]).state).toBe("fresh");
  });
});

describe("signingKeysFor", () => {
  const fetcher = vi.fn();
  beforeEach(() => {
    resetSigningKeys();
    fetcher.mockReset();
    fetcher.mockImplementation(async () => new Response(JSON.stringify({ keys: [{ kid: "key-1", kty: "EC" }] })));
  });

  it("fetches the public key set once and keeps it for 10 minutes", async () => {
    expect(await signingKeysFor("key-1", url, "pk", now, fetcher)).toEqual({ keys: [{ kid: "key-1", kty: "EC" }] });
    expect(await signingKeysFor("key-1", url, "pk", now + 60_000, fetcher)).not.toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${url}/auth/v1/.well-known/jwks.json`);
    await signingKeysFor("key-1", url, "pk", now + 11 * 60_000, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("lets made-up key ids cause at most one fetch every 5 minutes", async () => {
    for (let index = 0; index < 20; index += 1) {
      expect(await signingKeysFor(`made-up-${index}`, url, "pk", now + index * 1000, fetcher)).toBeNull();
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
    await signingKeysFor("made-up", url, "pk", now + 5 * 60_000, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps working on the keys it holds when the fetch fails", async () => {
    await signingKeysFor("key-1", url, "pk", now, fetcher);
    fetcher.mockRejectedValue(new Error("down"));
    expect(await signingKeysFor("key-1", url, "pk", now + 11 * 60_000, fetcher)).not.toBeNull();
  });
});
