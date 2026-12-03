import { beforeEach, describe, expect, it } from "vitest";
import { onRequest as middleware } from "@/functions/_middleware";
import {
  clearedCookie,
  cookieName,
  hasSession,
  isSameOrigin,
  isSampleSlug,
  maxFieldLength,
  signIn
} from "@/functions/_shared/sample-admin";

// Test-only values, made up here and used nowhere else.
const testId = "test-admin";
const testPassword = "test-password-long-enough-1";
const env = { SAMPLE_ADMIN_ID: testId, SAMPLE_ADMIN_PASSWORD: testPassword };

let visitor = 0;
function request(path = "/api/sample-admin/sign-in", cookie = "") {
  return new Request(`https://automation.example${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": `203.0.113.${visitor}`, ...(cookie ? { Cookie: cookie } : {}) }
  });
}

function cookieValue(setCookie: string) {
  return setCookie.split(";")[0] ?? "";
}

beforeEach(() => {
  visitor += 1;
});

describe("sample admin sign-in", () => {
  it("knows the three sample builds and nothing else", () => {
    expect(["assistant", "crm", "workflow"].every((slug) => isSampleSlug(slug))).toBe(true);
    expect(isSampleSlug("lumanguide")).toBe(false);
    expect(isSampleSlug(undefined)).toBe(false);
  });

  it("is off until both variables are set, and with a short password", async () => {
    expect(await signIn(request(), {}, testId, testPassword)).toMatchObject({ ok: false });
    expect(await signIn(request(), { SAMPLE_ADMIN_ID: testId, SAMPLE_ADMIN_PASSWORD: "short" }, testId, "short")).toMatchObject({
      ok: false
    });
  });

  it("sets an httpOnly, secure, sameSite cookie for 8 hours scoped to /showcase", async () => {
    const result = await signIn(request(), env, ` ${testId.toUpperCase()} `, testPassword);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cookie).toContain(`${cookieName}=`);
    expect(result.cookie).toContain("HttpOnly");
    expect(result.cookie).toContain("Secure");
    expect(result.cookie).toContain("SameSite=Lax");
    expect(result.cookie).toContain("Path=/showcase");
    expect(result.cookie).toContain("Max-Age=28800");
    expect(result.cookie).not.toContain(testPassword);
    expect(await hasSession(request("/showcase/crm/admin/panel", cookieValue(result.cookie)), env)).toBe(true);
  });

  it("rejects wrong details without saying which one was wrong", async () => {
    const wrongPassword = await signIn(request(), env, testId, "nope-nope-nope-nope");
    const wrongId = await signIn(request(), env, "someone-else", testPassword);
    expect(wrongPassword).toEqual(wrongId);
    expect(wrongPassword.ok).toBe(false);
  });

  it("locks sign-in for a visitor after five wrong tries", async () => {
    const req = request();
    for (let i = 0; i < 5; i++) await signIn(req, env, testId, "wrong-password-xxxxx");
    const locked = await signIn(req, env, testId, testPassword);
    expect(locked).toMatchObject({ ok: false });
    if (!locked.ok) expect(locked.message).toContain("15 minutes");
  });

  it("signs everyone out when the password changes, and rejects forged or expired cookies", async () => {
    const result = await signIn(request(), env, testId, testPassword);
    if (!result.ok) throw new Error("sign-in failed");
    const cookie = cookieValue(result.cookie);
    expect(await hasSession(request("/", cookie), { ...env, SAMPLE_ADMIN_PASSWORD: `${testPassword}-new` })).toBe(false);
    expect(await hasSession(request("/", `${cookieName}=9999999999.forged`), env)).toBe(false);
    expect(await hasSession(request("/", `${cookieName}=1.${cookie.split(".")[1]}`), env)).toBe(false);
    expect(clearedCookie).toContain("Max-Age=0");
  });
});

describe("panel guard", () => {
  const served = () => Promise.resolve(new Response("panel", { status: 200 }));

  it("sends a visitor without a session from the panel and its page data to the sign-in page", async () => {
    for (const path of [
      "/showcase/assistant/admin/panel",
      "/showcase/assistant/admin/panel/",
      "/showcase/assistant/admin/panel.txt",
      "/showcase/assistant/admin/panel/__next.showcase.assistant.admin.panel.__PAGE__.txt",
      "/showcase/assistant/admin/__next.showcase.assistant.admin.panel.txt",
      // Paths the static file server also answers with the panel: letter case, doubled slashes, %-escapes, dot segments.
      "/showcase/assistant/admin/Panel",
      "/Showcase/assistant/admin/panel",
      "/showcase//assistant/admin/panel",
      "//showcase/assistant/admin/panel",
      "/showcase/assistant/admin//panel",
      "/showcase/assistant/admin/%70anel",
      "/showcase/%61ssistant/admin/panel",
      "/showcase/assistant/admin%2Fpanel",
      "/showcase/assistant/admin%252Fpanel",
      "/showcase/assistant/./admin/panel"
    ]) {
      const response = await middleware({ request: request(path), env, next: served });
      expect(response.status, path).toBe(302);
      expect(response.headers.get("Location")).toBe("/showcase/assistant/admin");
    }
  });

  it("serves the panel with a session, never cached, and skips the sign-in page", async () => {
    const result = await signIn(request(), env, testId, testPassword);
    if (!result.ok) throw new Error("sign-in failed");
    const cookie = cookieValue(result.cookie);
    const panel = await middleware({ request: request("/showcase/crm/admin/panel", cookie), env, next: served });
    expect(panel.status).toBe(200);
    expect(panel.headers.get("Cache-Control")).toBe("private, no-store");
    const signInPage = await middleware({ request: request("/showcase/crm/admin", cookie), env, next: served });
    expect(signInPage.headers.get("Location")).toBe("/showcase/crm/admin/panel");
  });

  it("leaves the public sample pages alone", async () => {
    const response = await middleware({ request: request("/showcase/workflow"), env, next: served });
    expect(response.status).toBe(200);
  });
});

describe("request checks", () => {
  const post = (headers: Record<string, string>) =>
    new Request("https://automation.example/api/sample-admin/sign-in", { method: "POST", headers });

  it("accepts this site's own pages and refuses other sites", () => {
    expect(isSameOrigin(post({ Origin: "https://automation.example" }))).toBe(true);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(post({ Origin: "https://elsewhere.example" }))).toBe(false);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "cross-site" }))).toBe(false);
  });

  it("refuses an over-long ID or password without comparing it", async () => {
    const long = "x".repeat(maxFieldLength + 1);
    expect(await signIn(request(), env, long, testPassword)).toMatchObject({ ok: false });
    expect(await signIn(request(), env, testId, long)).toMatchObject({ ok: false });
  });
});
