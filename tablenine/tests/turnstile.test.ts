import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => (name === "x-nonce" ? "nonce-1" : null) })
}));

const { turnstileRefusal, turnstileWidget, verifyTurnstile } = await import("@/lib/turnstile");

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TURNSTILE_SITE_KEY", "site-key");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("verifyTurnstile", () => {
  it("is off, with no call to Cloudflare, unless both keys are set", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(await verifyTurnstile(undefined, "diner", null)).toBe("ok");
    expect(await turnstileWidget()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a missing or oversized token without calling Cloudflare", async () => {
    expect(await verifyTurnstile(undefined, "diner", null)).toBe("refused");
    expect(await verifyTurnstile("", "diner", null)).toBe("refused");
    expect(await verifyTurnstile("x".repeat(2049), "diner", null)).toBe("refused");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the secret, token and visitor IP, with a timeout", async () => {
    fetchMock.mockResolvedValue(answer({ success: true, action: "diner" }));
    expect(await verifyTurnstile("token", "diner", "203.0.113.9")).toBe("ok");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = init.body as URLSearchParams;
    expect(body.get("secret")).toBe("secret-key");
    expect(body.get("response")).toBe("token");
    expect(body.get("remoteip")).toBe("203.0.113.9");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses a failed check or a token made for another form", async () => {
    fetchMock.mockResolvedValueOnce(answer({ success: false, "error-codes": ["invalid-input-response"] }));
    expect(await verifyTurnstile("token", "diner", null)).toBe("refused");
    fetchMock.mockResolvedValueOnce(answer({ success: true, action: "sign_in" }));
    expect(await verifyTurnstile("token", "diner", null)).toBe("refused");
  });

  it("refuses a token solved on another site once SITE_URL is set", async () => {
    vi.stubEnv("SITE_URL", "https://tablenine.example.test");
    fetchMock.mockResolvedValueOnce(answer({ success: true, action: "diner", hostname: "elsewhere.example" }));
    expect(await verifyTurnstile("token", "diner", null)).toBe("refused");
    fetchMock.mockResolvedValueOnce(answer({ success: true, action: "diner", hostname: "tablenine.example.test" }));
    expect(await verifyTurnstile("token", "diner", null)).toBe("ok");
  });

  it("reports Cloudflare being unreachable separately", async () => {
    fetchMock.mockRejectedValueOnce(new Error("timed out"));
    expect(await verifyTurnstile("token", "diner", null)).toBe("unavailable");
    fetchMock.mockResolvedValueOnce(answer({}, 503));
    expect(await verifyTurnstile("token", "diner", null)).toBe("unavailable");
  });
});

describe("turnstileRefusal", () => {
  it("lets orders through when Cloudflare is down, but not codes or sign-in", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("down"));
    expect(await turnstileRefusal("token", "diner", null, true)).toBeNull();
    expect(await turnstileRefusal("token", "sign_in", null, false)).toMatch(/isn't answering/);
    log.mockRestore();
  });

  it("never lets a failed check through", async () => {
    fetchMock.mockResolvedValue(answer({ success: false }));
    expect(await turnstileRefusal("token", "diner", null, true)).toMatch(/didn't pass/);
  });
});

describe("turnstileWidget", () => {
  it("gives the page the site key and this request's nonce", async () => {
    expect(await turnstileWidget()).toEqual({ siteKey: "site-key", nonce: "nonce-1" });
  });
});
