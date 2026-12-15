import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const cookieStore = { get: vi.fn(), set: vi.fn() };
let requestHeaders: Record<string, string> = {};

vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ rpc }) }));
vi.mock("@/lib/env", () => ({ supabaseSecretKey: () => "test-secret" }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => requestHeaders[name] ?? null }),
  cookies: async () => cookieStore
}));

const { takeVisitorHit, visitorIp, visitorLimits, visitorNetwork } = await import("../src/lib/ratelimit");

const from = (values: Record<string, string>) => (name: string) => values[name] ?? null;

describe("visitorIp", () => {
  it("prefers Cloudflare's header", () => {
    expect(visitorIp(from({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1" }))).toBe(
      "203.0.113.9"
    );
  });

  it("falls back to x-real-ip, then the first x-forwarded-for address", () => {
    expect(visitorIp(from({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(visitorIp(from({ "x-forwarded-for": " 198.51.100.2 , 10.0.0.1" }))).toBe("198.51.100.2");
  });

  it("returns null without any address", () => {
    expect(visitorIp(from({}))).toBeNull();
  });
});

describe("visitorNetwork", () => {
  it("keeps an IPv4 address whole", () => {
    expect(visitorNetwork("152.59.184.103")).toBe("152.59.184.103");
  });

  it("counts every IPv6 address in a /64 as one network", () => {
    const a = visitorNetwork("2409:40e3:2046:cd81:1c2a:9f3b:aa01:7");
    expect(a).toBe("2409:40e3:2046:cd81::/64");
    expect(visitorNetwork("2409:40E3:2046:CD81::1")).toBe(a);
    expect(visitorNetwork("2409:40e3:2046:cd81:ffff:ffff:ffff:ffff")).toBe(a);
    expect(visitorNetwork("[2409:40e3:2046:cd81::abcd]")).toBe(a);
    expect(visitorNetwork("2409:40e3:2046:cd81::abcd%eth0")).toBe(a);
    expect(visitorNetwork("2409:40e3:2046:cd82::1")).not.toBe(a);
  });

  it("expands short forms the same way", () => {
    expect(visitorNetwork("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(visitorNetwork("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8:0:0::/64");
    expect(visitorNetwork("::1")).toBe("0:0:0:0::/64");
  });

  it("treats IPv4 written as IPv6 as the IPv4 address", () => {
    expect(visitorNetwork("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(visitorNetwork("::ffff:cb00:7109")).toBe("203.0.113.9");
  });

  it("leaves text that isn't an address as it is", () => {
    expect(visitorNetwork("1:2:3")).toBe("1:2:3");
    expect(visitorNetwork("1::2::3")).toBe("1::2::3");
  });
});

describe("visitorLimits", () => {
  it("counts a diner by browser, with a much higher network backstop", () => {
    expect(visitorLimits.code.person).toEqual({ perMinute: 3, perHour: 10 });
    for (const kind of ["code", "order"] as const) {
      const { person, network } = visitorLimits[kind];
      expect(person?.perMinute).toBeLessThan(person?.perHour ?? 0);
      expect(network.perHour).toBeGreaterThanOrEqual((person?.perHour ?? 0) * 5);
    }
  });

  it("counts staff sign-in by network only", () => {
    expect(visitorLimits.sign_in.person).toBeUndefined();
    expect(visitorLimits.sign_in.network).toEqual({ perMinute: 5, perHour: 20 });
  });
});

describe("takeVisitorHit", () => {
  beforeEach(() => {
    rpc.mockReset();
    cookieStore.get.mockReset();
    cookieStore.set.mockReset();
    requestHeaders = { "cf-connecting-ip": "2409:40e3:2046:cd81::7" };
  });

  it("checks the browser and the network together", async () => {
    cookieStore.get.mockReturnValue({ value: "0123456789abcdef0123456789abcdef" });
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2] }, error: null });
    const pass = await takeVisitorHit("order");
    expect(pass.ok).toBe(true);
    expect(cookieStore.set).not.toHaveBeenCalled();
    const [name, args] = rpc.mock.calls[0] ?? [];
    expect(name).toBe("visitor_take");
    expect(args.hit_kind).toBe("order");
    expect(args.checks.map((check: { scope: string }) => check.scope)).toEqual(["person", "network"]);
    expect(args.checks[1].per_hour).toBe(visitorLimits.order.network.perHour);
    for (const check of args.checks) expect(check.visitor).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives every address in a /64 the same network key", async () => {
    rpc.mockResolvedValue({ data: { ok: true, ids: [1] }, error: null });
    await takeVisitorHit("sign_in");
    requestHeaders = { "cf-connecting-ip": "2409:40e3:2046:cd81:dead:beef:1:2" };
    await takeVisitorHit("sign_in");
    const keys = rpc.mock.calls.map(([, args]) => args.checks[0].visitor);
    expect(keys[0]).toBe(keys[1]);
    expect(rpc.mock.calls[0]?.[1].checks).toHaveLength(1);
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("gives a new browser its own id", async () => {
    cookieStore.get.mockReturnValue({ value: "not-an-id" });
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2] }, error: null });
    await takeVisitorHit("code");
    const [name, value, options] = cookieStore.set.mock.calls[0] ?? [];
    expect(name).toBe("tn_browser");
    expect(value).toMatch(/^[0-9a-f]{32}$/);
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("says which limit refused the visitor and for how long", async () => {
    rpc.mockResolvedValue({ data: { ok: false, scope: "network", retry_after: 1500 }, error: null });
    expect(await takeVisitorHit("order")).toEqual({ ok: false, scope: "network", retryAfterSeconds: 1500 });
  });

  it("gives the hits back when asked", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, ids: [7, 8] }, error: null });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const pass = await takeVisitorHit("code");
    if (!pass.ok) throw new Error("expected a pass");
    await pass.release();
    expect(rpc).toHaveBeenLastCalledWith("visitor_release", { hit_ids: [7, 8] });
  });

  it("allows the request and logs when the database can't answer", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: "function visitor_take does not exist" } });
    expect((await takeVisitorHit("order")).ok).toBe(true);
    rpc.mockResolvedValue({ data: { ok: false, scope: "someone" }, error: null });
    expect((await takeVisitorHit("order")).ok).toBe(true);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
