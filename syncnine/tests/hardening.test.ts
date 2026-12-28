import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Check, resetLocalHits, takeHits } from "@/lib/limiter";
import { httpsLink } from "@/lib/links";
import { isSignatureHeader, isVerificationRequest } from "@/lib/meta/signature";
import { isMetaFileUrl } from "@/lib/meta/whatsapp";

vi.mock("server-only", () => ({}));
const metaApp = vi.fn();
vi.mock("@/lib/connections", () => ({ metaApp: () => metaApp() }));
const workspace = vi.hoisted(() => ({ id: "one" }));
vi.mock("@/lib/workspace", () => ({ currentWorkspace: async () => workspace.id }));

describe("the limiter's memory gate", () => {
  const check: Check = { scope: "network", visitor: "v1", limit: { perMinute: 3, perHour: 20 } };
  const client = () => ({ rpc: vi.fn(async () => ({ data: { ok: true, ids: [1] }, error: null })) });
  const minute = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);

  beforeEach(() => resetLocalHits());

  it("stops a flood from one network before it reaches the database", async () => {
    const db = client();
    for (let index = 0; index < 3; index += 1)
      expect((await takeHits(db, "sign_in", [check], minute + index)).ok).toBe(true);
    const refused = await takeHits(db, "sign_in", [check], minute + 30_000);
    expect(refused).toEqual({ ok: false, scope: "network", retryAfterSeconds: 30 });
    for (let index = 0; index < 50; index += 1) await takeHits(db, "sign_in", [check], minute + 31_000);
    expect(db.rpc).toHaveBeenCalledTimes(3);
  });

  it("lets the network try again the next minute, and counts each network apart", async () => {
    const db = client();
    for (let index = 0; index < 4; index += 1) await takeHits(db, "sign_in", [check], minute);
    expect((await takeHits(db, "sign_in", [check], minute + 60_000)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [{ ...check, visitor: "v2" }], minute)).ok).toBe(true);
  });

  it("gives back sign-ins that worked, so a team can sign in together from one place", async () => {
    const db = client();
    for (let index = 0; index < 8; index += 1) {
      const pass = await takeHits(db, "sign_in", [check], minute + index);
      expect(pass.ok).toBe(true);
      if (pass.ok) await pass.release();
    }
    for (let index = 0; index < 2; index += 1) await takeHits(db, "sign_in", [check], minute + 20);
    expect((await takeHits(db, "sign_in", [check], minute + 21)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [check], minute + 22)).ok).toBe(false);
  });
});

describe("webhook shape checks", () => {
  it("knows Meta's signature header", () => {
    expect(isSignatureHeader(`sha256=${"a".repeat(64)}`)).toBe(true);
    expect(isSignatureHeader(`sha256=${"A".repeat(64)}`)).toBe(true);
    for (const header of [
      null,
      "",
      "sha256=",
      `sha1=${"a".repeat(40)}`,
      `sha256=${"g".repeat(64)}`,
      `sha256=${"a".repeat(65)}`
    ])
      expect(isSignatureHeader(header)).toBe(false);
  });

  it("knows Meta's verification request", () => {
    const params = (query: string) => new URLSearchParams(query);
    expect(isVerificationRequest(params("hub.mode=subscribe&hub.verify_token=abcdef12&hub.challenge=123"))).toBe(true);
    expect(isVerificationRequest(params("hub.mode=subscribe&hub.verify_token=abc&hub.challenge=123"))).toBe(false);
    expect(isVerificationRequest(params("hub.verify_token=abcdef12&hub.challenge=123"))).toBe(false);
    expect(isVerificationRequest(params("hub.mode=subscribe&hub.verify_token=abcdef12"))).toBe(false);
    expect(
      isVerificationRequest(params(`hub.mode=subscribe&hub.verify_token=abcdef12&hub.challenge=${"1".repeat(201)}`))
    ).toBe(false);
    expect(isVerificationRequest(params(""))).toBe(false);
  });
});

describe("the webhook's copy of the app", () => {
  afterEach(async () => {
    (await import("@/lib/webhook-app")).forgetWebhookApp();
    metaApp.mockReset();
  });

  it("reads the database once per 30 seconds, and again after a mismatch at most every 5 seconds", async () => {
    const { webhookApp, webhookAppAgain } = await import("@/lib/webhook-app");
    metaApp.mockResolvedValueOnce({ appSecret: "old" }).mockResolvedValue({ appSecret: "new" });
    expect(await webhookApp(0)).toEqual({ appSecret: "old" });
    expect(await webhookApp(29_000)).toEqual({ appSecret: "old" });
    expect(await webhookAppAgain(4_000)).toBeNull();
    expect(metaApp).toHaveBeenCalledTimes(1);
    expect(await webhookAppAgain(6_000)).toEqual({ appSecret: "new" });
    expect(await webhookAppAgain(7_000)).toBeNull();
    expect(await webhookApp(20_000)).toEqual({ appSecret: "new" });
    expect(metaApp).toHaveBeenCalledTimes(2);
  });

  it("never answers one business with another one's app", async () => {
    const { webhookApp } = await import("@/lib/webhook-app");
    metaApp.mockResolvedValueOnce({ appSecret: "one" }).mockResolvedValueOnce({ appSecret: "two" });
    expect(await webhookApp(0)).toEqual({ appSecret: "one" });
    workspace.id = "two";
    expect(await webhookApp(1)).toEqual({ appSecret: "two" });
    workspace.id = "one";
    expect(await webhookApp(2)).toEqual({ appSecret: "one" });
  });
});

describe("links and downloads", () => {
  it("only sends the WhatsApp token to Meta's file hosts", () => {
    expect(isMetaFileUrl("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1")).toBe(true);
    expect(isMetaFileUrl("https://scontent.xx.fbcdn.net/v/t1/abc.jpg")).toBe(true);
    for (const url of [
      "http://lookaside.fbsbx.com/x",
      "https://fbsbx.com.evil.example/x",
      "https://evilfbsbx.com/x",
      "https://user:pass@lookaside.fbsbx.com/x",
      "https://169.254.169.254/latest",
      "not a url"
    ])
      expect(isMetaFileUrl(url)).toBe(false);
  });

  it("links a permalink only when it is https", () => {
    expect(httpsLink("https://www.instagram.com/p/abc/")).toBe("https://www.instagram.com/p/abc/");
    expect(httpsLink("javascript:alert(1)")).toBe("");
    expect(httpsLink("data:text/html,hi")).toBe("");
    expect(httpsLink("http://example.com")).toBe("");
    expect(httpsLink("")).toBe("");
    expect(httpsLink(null)).toBe("");
  });
});

describe("regex rules can't freeze the Worker", () => {
  it("refuses patterns that can take very long on a crafted message", async () => {
    const { regexProblem } = await import("@/lib/domain");
    for (const pattern of [
      "(a+)+",
      "(a|aa)+$",
      "(?:ab)*c",
      "([a-z]+)*",
      "(x){2,}",
      "\\d+\\d+\\d+x",
      ".*a.*b.*c",
      "(a)\\1",
      "a?b?c?d?e?"
    ])
      expect(regexProblem(pattern), pattern).not.toBe("");
    expect(regexProblem("x".repeat(101))).toContain("100 characters");
  });

  it("keeps ordinary patterns", async () => {
    const { regexProblem } = await import("@/lib/domain");
    for (const pattern of [
      "price|cost",
      "^(hi|hello)\\b",
      "order\\s*#?\\d+",
      "[a-z]+@[a-z]+",
      "(?:yes|no)?$",
      "\\d{4,6}",
      "a+?b"
    ])
      expect(regexProblem(pattern), pattern).toBe("");
  });

  it("only looks at the start of a long message", async () => {
    const { ruleMatches, regexSampleLength } = await import("@/lib/domain");
    const rule = { keywords: ["refund"], match: "regex" as const };
    expect(ruleMatches(rule, `${"x".repeat(regexSampleLength)} refund`)).toBe(false);
    expect(ruleMatches(rule, "I want a refund")).toBe(true);
  });

  it("finishes quickly on the worst message for the slowest allowed pattern", async () => {
    const { ruleMatches, regexProblem } = await import("@/lib/domain");
    const pattern = ".*a.*b";
    expect(regexProblem(pattern)).toBe("");
    const started = performance.now();
    ruleMatches({ keywords: [pattern], match: "regex" }, "a".repeat(5000));
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe("auto-reply limits", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

  it("answers once per rule in 10 minutes", async () => {
    const { autoReplyRoom } = await import("@/lib/domain");
    expect(autoReplyRoom([], "r1", now)).toBe(true);
    expect(autoReplyRoom([{ rule_id: "r1", created_at: ago(3) }], "r1", now)).toBe(false);
    expect(autoReplyRoom([{ rule_id: "r1", created_at: ago(11) }], "r1", now)).toBe(true);
    expect(autoReplyRoom([{ rule_id: "r2", created_at: ago(1) }], "r1", now)).toBe(true);
  });

  it("stops after 20 auto-replies to one person in an hour, from any rules", async () => {
    const { autoReplyRoom } = await import("@/lib/domain");
    const many = Array.from({ length: 20 }, (_, index) => ({ rule_id: `r${index}`, created_at: ago(30) }));
    expect(autoReplyRoom(many.slice(0, 19), "new", now)).toBe(true);
    expect(autoReplyRoom(many, "new", now)).toBe(false);
  });
});

describe("files held in memory", () => {
  it("stops reading a response as soon as it passes the limit", async () => {
    const { readCappedBytes } = await import("@/lib/body");
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
      }
    });
    expect(await readCappedBytes(new Response(stream), 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
    expect((await readCappedBytes(new Response(new Uint8Array(100)), 4096))?.byteLength).toBe(100);
    const declared = new Response("x", { headers: { "content-length": "999999" } });
    expect(await readCappedBytes(declared, 4096)).toBeNull();
  });
});

describe("the call budget (Cloudflare's limit on outside calls per run)", () => {
  it("counts each run's calls apart and keeps a few back", async () => {
    const { callsLeft, countCall, withCallBudget } = await import("@/lib/call-budget");
    expect(callsLeft()).toBe(Number.POSITIVE_INFINITY);
    await Promise.all([
      withCallBudget(50, async () => {
        for (let index = 0; index < 10; index += 1) countCall();
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(callsLeft()).toBe(37);
      }),
      withCallBudget(50, async () => {
        countCall();
        await new Promise((resolve) => setTimeout(resolve, 1));
        expect(callsLeft()).toBe(46);
      })
    ]);
  });

  it("reads the plan's limit, or 50 (Workers Free)", async () => {
    const { callLimitFrom } = await import("@/lib/call-budget");
    expect(callLimitFrom("10000")).toBe(10000);
    expect(callLimitFrom(undefined)).toBe(50);
    expect(callLimitFrom("5")).toBe(50);
    expect(callLimitFrom("lots")).toBe(50);
  });

  it("prices delivery receipts by group, so a big batch fits in one run", async () => {
    const { receiptCalls } = await import("@/lib/domain");
    const many = (status: string, count: number) => Array.from({ length: count }, () => ({ status }));
    expect(receiptCalls([...many("sent", 40), ...many("delivered", 40), ...many("read", 40)])).toBe(6);
    expect(receiptCalls(many("delivered", 450))).toBe(6);
    expect(receiptCalls([...many("failed", 3), ...many("read", 1)])).toBe(8);
  });
});

describe("calls that work on Cloudflare Workers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never asks fetch for redirect: error, which Workers refuse (every call would fail)", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name) && /redirect:\s*["']error["']/.test(readFileSync(path, "utf8")))
          offenders.push(path);
      }
    };
    walk("src");
    expect(offenders).toEqual([]);
  });

  it("calls Meta with manual redirects and treats a redirect as an error", async () => {
    vi.doMock("@/lib/subscription", () => ({ sendingPaused: async () => false, pausedMessage: "" }));
    const { graph } = await import("@/lib/meta/graph");
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: "https://example.com" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await graph("123", { token: "t" });
    expect(result.ok).toBe(false);
    expect((fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].redirect).toBe("manual");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ id: "123" }), { status: 200 }));
    expect(await graph("123", { token: "t" })).toEqual({ ok: true, data: { id: "123" } });
  });
});

describe("Meta token errors", () => {
  it("keeps Meta's reason so staff can see why the token stopped working", async () => {
    const { explainGraphError } = await import("@/lib/meta/graph");
    const message = explainGraphError({
      status: 400,
      code: 190,
      subcode: 460,
      message:
        "Error validating access token: The session has been invalidated because the user changed their password."
    });
    expect(message).toContain("the user changed their password");
    expect(message).toContain("Connect again in settings.");
    expect(explainGraphError({ status: 400, code: 190, subcode: 0, message: "" })).toBe(
      "Meta says the access token has expired or was revoked. Connect again in settings."
    );
  });
});
