import { afterEach, describe, expect, it, vi } from "vitest";
import {
  candidateSecrets,
  facebookDialogUrl,
  facebookUserToken,
  instagramUserToken,
  isSecretProblem,
  startSignIn
} from "@/lib/oauth";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("starting a sign-in", () => {
  it("puts the one-time state on the redirect itself, with the flow", () => {
    let sent = "";
    const response = startSignIn(
      "instagram",
      (state) => {
        sent = state;
        return `https://www.facebook.com/v27.0/dialog/oauth?state=${state}`;
      },
      "facebook"
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(`state=${sent}`);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`sn_oauth_instagram=${sent}.facebook`);
    expect(cookie).toContain("Path=/api/oauth/instagram");
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
  });

  it("sends a Login URL sign-in back to the page it started on", () => {
    const url = new URL(facebookDialogUrl("1438120711449733", "s", "3411167989074242", "instagram"));
    expect(url.searchParams.get("client_id")).toBe("1438120711449733");
    expect(url.searchParams.get("config_id")).toBe("3411167989074242");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/oauth\/instagram\/callback$/);
    expect(url.searchParams.get("scope")).toBeNull();
  });
});

describe("App Secrets", () => {
  it("tries each saved secret once", () => {
    expect(candidateSecrets("a", undefined, "a", "", "b")).toEqual(["a", "b"]);
    expect(isSecretProblem("Error validating client secret.")).toBe(true);
    expect(isSecretProblem("Invalid client_secret")).toBe(true);
    expect(isSecretProblem("This authorization code has been used.")).toBe(false);
  });

  it("moves to the next saved secret when Meta says the secret is wrong", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { message: "Error validating client secret.", code: 1 } }, 400))
      .mockResolvedValueOnce(json({ access_token: "short" }))
      .mockResolvedValueOnce(json({ access_token: "long" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await facebookUserToken("123456", ["wrong", "right"], "code", "instagram");
    expect(result).toEqual({ ok: true, data: { token: "long" } });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("client_secret=right");
  });

  it("stops at other errors, so a used code isn't tried again", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json({ error: { message: "This authorization code has been used.", code: 100 } }, 400));
    vi.stubGlobal("fetch", fetchMock);
    const result = await facebookUserToken("123456", ["one", "two"], "code");
    expect(result.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does the same for Instagram Login", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error_type: "OAuthException", error_message: "Invalid client secret" }, 400))
      .mockResolvedValueOnce(json({ access_token: "short", permissions: "instagram_business_basic" }))
      .mockResolvedValueOnce(json({ access_token: "long", expires_in: 5_184_000 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await instagramUserToken("123456", ["fb-secret", "ig-secret"], "code#_");
    expect(result).toEqual({
      ok: true,
      data: { token: "long", expiresIn: 5_184_000, permissions: ["instagram_business_basic"] }
    });
  });
});
