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

const {
  numberTries,
  paidCodeLimits,
  placeLimits,
  takeVisitorHit,
  visitorIp,
  visitorLimits,
  visitorNetwork,
  visitorWideNetwork
} = await import("../src/lib/ratelimit");
const { fallbackTake, resetFallback } = await import("../src/lib/limiter");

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

describe("visitorWideNetwork", () => {
  it("groups IPv6 by /48 and leaves IPv4 alone", () => {
    expect(visitorWideNetwork("2409:40e3:2046:cd81::7")).toBe("2409:40e3:2046::/48");
    expect(visitorWideNetwork("2409:40e3:2046:ffff::1")).toBe("2409:40e3:2046::/48");
    expect(visitorWideNetwork("152.59.184.103")).toBeNull();
    expect(visitorWideNetwork("::ffff:203.0.113.9")).toBeNull();
    expect(visitorWideNetwork("not an address")).toBeNull();
  });
});

describe("limits", () => {
  it("keep one network's share of a QR code well under the per-code limits", () => {
    expect(placeLimits.order.table.perTenMinutes ?? 0).toBeLessThanOrEqual(15 / 4);
    expect(placeLimits.order.pickup.perTenMinutes ?? 0).toBeLessThanOrEqual(120 / 4);
    expect(placeLimits.code.table.perTenMinutes ?? 0).toBeLessThanOrEqual(30 / 4);
    expect(placeLimits.code.pickup.perTenMinutes ?? 0).toBeLessThanOrEqual(150 / 4);
  });

  it("cap paid codes per day for a browser and a network", () => {
    expect(paidCodeLimits.person?.perDay).toBeGreaterThan(0);
    expect(paidCodeLimits.network.perDay).toBeGreaterThan(0);
    expect(paidCodeLimits.network.perHour).toBeLessThan(visitorLimits.code.network.perHour);
  });

  it("let one network make only a third of a code's 15 tries", () => {
    expect(numberTries.perTenMinutes).toBe(5);
  });
});

describe("takeVisitorHit", () => {
  beforeEach(() => {
    rpc.mockReset();
    cookieStore.get.mockReset();
    cookieStore.set.mockReset();
    requestHeaders = { "cf-connecting-ip": "2409:40e3:2046:cd81::7" };
    resetFallback();
  });

  const scopes = () => rpc.mock.calls[0]?.[1].checks.map((check: { scope: string }) => check.scope);

  it("checks the browser, the network and the IPv6 /48 together", async () => {
    cookieStore.get.mockReturnValue({ value: "0123456789abcdef0123456789abcdef" });
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2, 3] }, error: null });
    const pass = await takeVisitorHit("order");
    expect(pass.ok).toBe(true);
    expect(cookieStore.set).not.toHaveBeenCalled();
    const [name, args] = rpc.mock.calls[0] ?? [];
    expect(name).toBe("visitor_take");
    expect(args.hit_kind).toBe("order");
    expect(scopes()).toEqual(["person", "network", "network"]);
    expect(args.checks[1].per_hour).toBe(visitorLimits.order.network.perHour);
    expect(args.checks[2].per_hour).toBe(visitorLimits.order.wide.perHour);
    for (const check of args.checks) expect(check.visitor).toMatch(/^[0-9a-f]{64}$/);
  });

  it("checks only the network for IPv4", async () => {
    requestHeaders = { "cf-connecting-ip": "152.59.184.103" };
    rpc.mockResolvedValue({ data: { ok: true, ids: [1] }, error: null });
    await takeVisitorHit("sign_in");
    expect(scopes()).toEqual(["network"]);
  });

  it("gives every address in a /64 the same network key", async () => {
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2] }, error: null });
    await takeVisitorHit("sign_in");
    requestHeaders = { "cf-connecting-ip": "2409:40e3:2046:cd81:dead:beef:1:2" };
    await takeVisitorHit("sign_in");
    const keys = rpc.mock.calls.map(([, args]) => args.checks[0].visitor);
    expect(keys[0]).toBe(keys[1]);
    expect(rpc.mock.calls[0]?.[1].checks).toHaveLength(2);
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("counts one QR code per network, with a 10-minute window, and more for a pickup point", async () => {
    requestHeaders = { "cf-connecting-ip": "152.59.184.103" };
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2, 3] }, error: null });
    await takeVisitorHit("order", { place: { code: "de3000000000000000000002", pickup: false } });
    await takeVisitorHit("order", { place: { code: "de3000000000000000000002", pickup: true } });
    await takeVisitorHit("order", { place: { code: "de3000000000000000000003", pickup: false } });
    const places = rpc.mock.calls.map(([, args]) =>
      args.checks.find((check: { scope: string }) => check.scope === "place")
    );
    expect(places[0].per_ten_minutes).toBe(placeLimits.order.table.perTenMinutes);
    expect(places[1].per_ten_minutes).toBe(placeLimits.order.pickup.perTenMinutes);
    expect(places[0].visitor).toBe(places[1].visitor);
    expect(places[0].visitor).not.toBe(places[2].visitor);
  });

  it("counts wrong codes per number and network", async () => {
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2, 3, 4] }, error: null });
    await takeVisitorHit("verify", { number: "+919999900001" });
    expect(scopes()).toEqual(["person", "network", "network", "number"]);
    const number = rpc.mock.calls[0]?.[1].checks[3];
    expect(number.per_ten_minutes).toBe(numberTries.perTenMinutes);
  });

  it("uses daily limits for paid codes", async () => {
    rpc.mockResolvedValue({ data: { ok: true, ids: [1, 2, 3] }, error: null });
    await takeVisitorHit("code", { paid: true });
    const [person, network] = rpc.mock.calls[0]?.[1].checks ?? [];
    expect(person.per_day).toBe(paidCodeLimits.person?.perDay);
    expect(network.per_day).toBe(paidCodeLimits.network.perDay);
    rpc.mockClear();
    await takeVisitorHit("code");
    expect(rpc.mock.calls[0]?.[1].checks[0].per_day).toBeUndefined();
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
    rpc.mockResolvedValue({ data: { ok: false, scope: "place", retry_after: 30 }, error: null });
    expect(await takeVisitorHit("order")).toEqual({ ok: false, scope: "place", retryAfterSeconds: 30 });
  });

  it("gives the hits back when asked", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, ids: [7, 8] }, error: null });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const pass = await takeVisitorHit("code");
    if (!pass.ok) throw new Error("expected a pass");
    await pass.release();
    expect(rpc).toHaveBeenLastCalledWith("visitor_release", { hit_ids: [7, 8] });
  });

  it("refuses paid and Auth-bound kinds when the database can't answer", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: "function visitor_take does not exist" } });
    for (const kind of ["code", "verify", "sign_in"] as const) {
      expect(await takeVisitorHit(kind)).toEqual({ ok: false, scope: "busy", retryAfterSeconds: 60 });
    }
    rpc.mockRejectedValue(new Error("fetch failed"));
    expect((await takeVisitorHit("code")).ok).toBe(false);
    log.mockRestore();
  });

  it("lets orders through on a fault, but only up to a per-minute count in this instance", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    cookieStore.get.mockReturnValue({ value: "0123456789abcdef0123456789abcdef" });
    rpc.mockResolvedValue({ data: { ok: false, scope: "someone" }, error: null });
    const results = [];
    for (let index = 0; index < (visitorLimits.order.person?.perMinute ?? 0) + 1; index += 1)
      results.push((await takeVisitorHit("order")).ok);
    expect(results.slice(0, -1).every(Boolean)).toBe(true);
    expect(results.at(-1)).toBe(false);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("stops waiting for the database after 3 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockReturnValue(new Promise(() => {}));
    let settled: unknown = null;
    void takeVisitorHit("code").then((pass) => {
      settled = pass;
    });
    for (let step = 0; step < 50 && !settled; step += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(settled).toEqual({ ok: false, scope: "busy", retryAfterSeconds: 60 });
    log.mockRestore();
    vi.useRealTimers();
  });
});

describe("fallbackTake", () => {
  it("frees up after a minute", () => {
    resetFallback();
    const check = { scope: "network" as const, visitor: "a".repeat(64), limit: { perMinute: 1, perHour: 10 } };
    expect(fallbackTake("order", [check], 0).ok).toBe(true);
    expect(fallbackTake("order", [check], 1000).ok).toBe(false);
    expect(fallbackTake("order", [check], 61_000).ok).toBe(true);
  });
});
