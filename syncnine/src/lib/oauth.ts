import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { randomToken, safeEqual } from "@/lib/crypto";
import { graphHosts, graphVersion, siteUrl } from "@/lib/env";
import { graph } from "@/lib/meta/graph";

/** Permissions asked for when connecting a Facebook Page (and the Instagram account linked to it). */
export const facebookScopes = [
  "pages_show_list",
  "pages_messaging",
  "pages_manage_metadata",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_manage_engagement",
  "pages_manage_posts",
  "business_management",
  "instagram_basic",
  "instagram_manage_messages",
  "instagram_manage_comments",
  "instagram_content_publish"
] as const;

/** What each Facebook permission lets SyncNine do, for the Connect and settings page. */
export const facebookScopeNames: Record<string, string> = {
  pages_show_list: "See your Pages",
  pages_messaging: "Messenger inbox",
  pages_manage_metadata: "Receive new messages and comments live",
  pages_read_engagement: "Read posts and comments",
  pages_read_user_content: "Read visitors' comments",
  pages_manage_engagement: "Reply to, hide and delete comments",
  pages_manage_posts: "Publish posts",
  business_management: "Pages owned by your business portfolio",
  instagram_basic: "Instagram account linked to the Page",
  instagram_manage_messages: "Instagram direct messages",
  instagram_manage_comments: "Instagram comments",
  instagram_content_publish: "Publish to Instagram"
};

export const instagramScopes = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
  "instagram_business_content_publish"
] as const;

export const instagramScopeNames: Record<string, string> = {
  instagram_business_basic: "Your Instagram account",
  instagram_business_manage_messages: "Direct messages",
  instagram_business_manage_comments: "Comments",
  instagram_business_content_publish: "Publish posts"
};

export type OAuthChannel = "facebook" | "instagram";

export const redirectUri = (channel: OAuthChannel) => `${siteUrl()}/api/oauth/${channel}/callback`;
const cookieName = (channel: OAuthChannel) => `sn_oauth_${channel}`;

/** Which Meta sign-in a callback is finishing: Instagram Login, or Facebook Login (scopes or a Login URL). */
export type SignInFlow = "instagram" | "facebook";

/**
 * Sends the person to Meta with a one-time state, kept in an httpOnly cookie for 10 minutes so a callback can't be
 * forged. The cookie is set on the redirect itself, so it always reaches the browser. It also notes the flow, so the
 * Instagram callback knows whether it got an Instagram Login code or a Facebook Login (Login URL) code.
 */
export function startSignIn(channel: OAuthChannel, dialog: (state: string) => string, flow: SignInFlow = channel) {
  const state = randomToken(24);
  const response = NextResponse.redirect(dialog(state));
  response.cookies.set(cookieName(channel), `${state}.${flow}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: `/api/oauth/${channel}`,
    maxAge: 600
  });
  return response;
}

/** The flow the state belongs to when it matches the cookie, otherwise null. */
export async function checkState(channel: OAuthChannel, given: string | null): Promise<SignInFlow | null> {
  const [expected = "", flow = ""] = ((await cookies()).get(cookieName(channel))?.value ?? "").split(".");
  if (!given || !expected || given.length !== expected.length || !safeEqual(given, expected)) return null;
  return flow === "facebook" || flow === "instagram" ? flow : channel;
}

/** Back to a settings page, clearing the one-time state so it can't be used twice. */
export function endSignIn(channel: OAuthChannel, url: string) {
  const response = NextResponse.redirect(url);
  response.cookies.set(cookieName(channel), "", { path: `/api/oauth/${channel}`, maxAge: 0 });
  return response;
}

/** The saved App Secrets to try, without repeats: whichever page a secret was saved on, it's used. */
export function candidateSecrets(...values: (string | undefined)[]) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

/** Meta's answer when the App Secret doesn't belong to the app, so the next saved one is worth trying. */
export const isSecretProblem = (message: string) => /client[_ ]?secret|app[_ ]?secret/i.test(message);

/** Facebook Login: with a Login for Business configuration id when one is set, otherwise with the scopes above. */
export function facebookDialogUrl(appId: string, state: string, configId?: string, channel: OAuthChannel = "facebook") {
  const url = new URL(`${graphHosts().dialog}/${graphVersion()}/dialog/oauth`);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri(channel));
  url.searchParams.set("state", state);
  if (configId) {
    url.searchParams.set("config_id", configId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("override_default_response_type", "true");
  } else {
    url.searchParams.set("scope", facebookScopes.join(","));
    url.searchParams.set("response_type", "code");
  }
  return url.toString();
}

export function instagramDialogUrl(instagramAppId: string, state: string) {
  const url = new URL(`${graphHosts().instagramDialog}/oauth/authorize`);
  url.searchParams.set("client_id", instagramAppId);
  url.searchParams.set("redirect_uri", redirectUri("instagram"));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", instagramScopes.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

/**
 * Code to a long-lived user token: the code exchange, then fb_exchange_token. Each saved App Secret is tried in turn
 * while Meta says the secret is wrong; `channel` is the callback the code was sent to.
 */
export async function facebookUserToken(
  appId: string,
  secrets: string[],
  code: string,
  channel: OAuthChannel = "facebook"
) {
  for (const [index, appSecret] of secrets.entries()) {
    const short = await graph<{ access_token?: string }>("oauth/access_token", {
      query: { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri(channel), code }
    });
    if (!short.ok) {
      if (isSecretProblem(short.error.message) && index < secrets.length - 1) continue;
      return short;
    }
    if (!short.data.access_token) return noToken();
    const long = await graph<{ access_token?: string }>("oauth/access_token", {
      query: {
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: short.data.access_token
      }
    });
    if (!long.ok) return long;
    return long.data.access_token ? { ok: true as const, data: { token: long.data.access_token } } : noToken();
  }
  return noSecret();
}

function noSecret() {
  return {
    ok: false as const,
    error: { status: 0, code: 0, subcode: 0, message: "No App Secret is saved. Save it on the settings page." }
  };
}

function noToken() {
  return { ok: false as const, error: { status: 200, code: 0, subcode: 0, message: "Meta returned no access token." } };
}

export type ManagedPage = {
  id: string;
  name: string;
  token: string;
  instagram: { id: string; username: string } | null;
};

/** The Pages the person can manage, each with its own token and linked Instagram account. */
export async function managedPages(userToken: string) {
  const result = await graph<{
    data?: {
      id: string;
      name?: string;
      access_token?: string;
      instagram_business_account?: { id?: string; username?: string };
    }[];
  }>("me/accounts", {
    token: userToken,
    query: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: 50 }
  });
  if (!result.ok) return result;
  const pages: ManagedPage[] = (result.data.data ?? [])
    .filter((page) => page.access_token)
    .map((page) => ({
      id: page.id,
      name: page.name ?? page.id,
      token: page.access_token ?? "",
      instagram: page.instagram_business_account?.id
        ? { id: page.instagram_business_account.id, username: page.instagram_business_account.username ?? "" }
        : null
    }));
  return { ok: true as const, data: pages };
}

/** Which permissions the person granted and which they declined. */
export async function grantedPermissions(userToken: string) {
  const result = await graph<{ data?: { permission: string; status: string }[] }>("me/permissions", {
    token: userToken
  });
  if (!result.ok) return { granted: [] as string[], declined: [] as string[] };
  const rows = result.data.data ?? [];
  return {
    granted: rows.filter((row) => row.status === "granted").map((row) => row.permission),
    declined: rows.filter((row) => row.status !== "granted").map((row) => row.permission)
  };
}

/**
 * Instagram Login: code to a short-lived token (api.instagram.com), then to a 60-day token (graph.instagram.com).
 * Each saved App Secret is tried in turn while Instagram says the secret is wrong.
 */
export async function instagramUserToken(instagramAppId: string, secrets: string[], code: string) {
  for (const [index, secret] of secrets.entries()) {
    const result = await instagramTokenWith(instagramAppId, secret, code);
    if (!result.ok && isSecretProblem(result.error.message) && index < secrets.length - 1) continue;
    return result;
  }
  return noSecret();
}

async function instagramTokenWith(instagramAppId: string, instagramAppSecret: string, code: string) {
  const form = new URLSearchParams({
    client_id: instagramAppId,
    client_secret: instagramAppSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri("instagram"),
    code: code.replace(/#_$/, "")
  });
  let shortToken = "";
  let permissions: string[] = [];
  try {
    const response = await fetch(`${graphHosts().instagramOauth}/oauth/access_token`, {
      method: "POST",
      body: form,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000)
    });
    const body = (await response.json().catch(() => null)) as {
      access_token?: string;
      permissions?: string[] | string;
      data?: { access_token?: string; permissions?: string[] | string }[];
      error_message?: string;
    } | null;
    const first = body?.data?.[0] ?? body;
    shortToken = first?.access_token ?? "";
    const granted = first?.permissions;
    permissions = Array.isArray(granted) ? granted : typeof granted === "string" ? granted.split(",") : [];
    if (!response.ok || !shortToken) {
      return {
        ok: false as const,
        error: {
          status: response.status,
          code: 0,
          subcode: 0,
          message: (body?.error_message ?? "Instagram didn't give an access token.").slice(0, 300)
        }
      };
    }
  } catch {
    return { ok: false as const, error: { status: 0, code: 0, subcode: 0, message: "Couldn't reach Instagram." } };
  }
  const long = await graph<{ access_token?: string; expires_in?: number }>("access_token", {
    host: "instagram",
    unversioned: true,
    query: { grant_type: "ig_exchange_token", client_secret: instagramAppSecret, access_token: shortToken }
  });
  if (!long.ok) return long;
  if (!long.data.access_token) return noToken();
  return {
    ok: true as const,
    data: { token: long.data.access_token, expiresIn: long.data.expires_in ?? 60 * 24 * 3600, permissions }
  };
}

/** A 60-day Instagram token renewed for another 60 days (allowed once it is a day old and still valid). */
export function refreshInstagramToken(token: string) {
  return graph<{ access_token?: string; expires_in?: number }>("refresh_access_token", {
    host: "instagram",
    unversioned: true,
    query: { grant_type: "ig_refresh_token", access_token: token }
  });
}

export function instagramMe(token: string) {
  return graph<{ id?: string; user_id?: string; username?: string }>("me", {
    host: "instagram",
    token,
    query: { fields: "id,user_id,username" }
  });
}
