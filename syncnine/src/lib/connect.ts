import "server-only";
import { type FacebookAccount, getConnection, type InstagramAccount, saveConnection } from "@/lib/connections";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { subscribeInstagram, subscribePage } from "@/lib/meta/social";
import { facebookScopes, grantedPermissions, instagramMe, managedPages, refreshInstagramToken } from "@/lib/oauth";

/**
 * Makes one of the signed-in person's Pages the connected Page: keeps its token, subscribes it to the app's webhooks
 * and, when an Instagram professional account is linked to it and Instagram isn't using its own login, connects that
 * account too.
 */
export async function choosePage(pageId: string, options: { takeInstagram?: boolean } = {}) {
  const facebook = await getConnection("facebook");
  const page = facebook.details.pages?.find((item) => item.id === pageId);
  const token = facebook.secrets.pageTokens?.[pageId];
  if (!page || !token) return "That Page isn't in the list. Connect Facebook again.";
  const account: FacebookAccount = {
    pageId,
    pageName: page.name,
    token,
    permissions: facebook.details.permissions ?? []
  };
  const subscribed = await subscribePage(account);
  await saveConnection("facebook", {
    connected: true,
    details: { ...facebook.details, pageId, pageName: page.name, subscribed: subscribed.ok },
    secrets: { pageToken: token }
  });
  await addLog("connect", `Facebook Page ${page.name} connected.`, { channel: "facebook" });
  if (!subscribed.ok) {
    await addLog("connect", `The Page couldn't be subscribed to updates: ${explainGraphError(subscribed.error)}`, {
      channel: "facebook",
      level: "error"
    });
  }
  const instagram = await getConnection("instagram");
  if (page.instagramId && (options.takeInstagram || instagram.details.login !== "instagram")) {
    await saveConnection("instagram", {
      connected: true,
      details: {
        userId: page.instagramId,
        username: page.instagramUsername ?? "",
        login: "facebook",
        pageId,
        permissions: (facebook.details.permissions ?? []).filter((name) => name.startsWith("instagram_")),
        subscribed: subscribed.ok
      }
    });
    await addLog("connect", `Instagram @${page.instagramUsername ?? page.instagramId} connected through the Page.`, {
      channel: "instagram"
    });
  }
  return "";
}

/** Which of the asked-for Facebook permissions are missing. */
export function missingFacebookPermissions(granted: string[]) {
  return facebookScopes.filter((scope) => scope !== "business_management" && !granted.includes(scope));
}

/** Subscribes the Page to webhooks again (after a permission was added, or if Meta dropped it). */
export async function resubscribePage() {
  const facebook = await getConnection("facebook");
  const token = facebook.secrets.pageToken;
  if (!facebook.details.pageId || !token) return "Connect a Page first.";
  const result = await subscribePage({
    pageId: facebook.details.pageId,
    pageName: facebook.details.pageName ?? "",
    token,
    permissions: []
  });
  await saveConnection("facebook", { details: { ...facebook.details, subscribed: result.ok } });
  return result.ok ? "" : explainGraphError(result.error);
}

/** Instagram Login: subscribes the account itself to the app's webhooks. */
export async function resubscribeInstagram() {
  const instagram = await getConnection("instagram");
  if (instagram.details.login === "facebook") return resubscribePage();
  const token = instagram.secrets.accessToken;
  if (!instagram.details.userId || !token) return "Connect Instagram first.";
  const account: InstagramAccount = {
    userId: instagram.details.userId,
    username: instagram.details.username ?? "",
    token,
    host: "instagram",
    login: "instagram",
    pageId: ""
  };
  const result = await subscribeInstagram(account);
  await saveConnection("instagram", { details: { ...instagram.details, subscribed: result.ok } });
  return result.ok ? "" : explainGraphError(result.error);
}

/** Saves a new Instagram Login token and the account it belongs to. */
export async function saveInstagramLogin(token: string, expiresIn: number, permissions: string[]) {
  const me = await instagramMe(token);
  if (!me.ok) return explainGraphError(me.error);
  const userId = me.data.user_id ?? me.data.id ?? "";
  if (!userId) return "Instagram didn't say which account this is.";
  await saveConnection("instagram", {
    connected: true,
    details: {
      userId,
      appScopedId: me.data.id ?? "",
      username: me.data.username ?? "",
      login: "instagram",
      permissions,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      refreshedAt: new Date().toISOString(),
      subscribed: false
    },
    secrets: { accessToken: token }
  });
  await addLog("connect", `Instagram @${me.data.username ?? userId} connected with Instagram Login.`, {
    channel: "instagram"
  });
  return resubscribeInstagram();
}

/**
 * Renews an Instagram Login token when it is more than a day old and has less than 50 days left (they last 60).
 * Called by the scheduler; does nothing for Facebook Login, whose Page token doesn't run out.
 */
export async function renewInstagramToken(now = new Date()) {
  const instagram = await getConnection("instagram");
  if (instagram.details.login !== "instagram" || !instagram.secrets.accessToken || !instagram.details.expiresAt) return;
  const expires = new Date(instagram.details.expiresAt).getTime();
  const refreshed = new Date(instagram.details.refreshedAt ?? 0).getTime();
  const day = 24 * 3600_000;
  if (expires - now.getTime() > 50 * day || now.getTime() - refreshed < day || expires < now.getTime()) return;
  const result = await refreshInstagramToken(instagram.secrets.accessToken);
  if (!result.ok || !result.data.access_token) {
    await addLog(
      "connect",
      `The Instagram token couldn't be renewed: ${result.ok ? "no token" : explainGraphError(result.error)}`,
      {
        channel: "instagram",
        level: "error"
      }
    );
    return;
  }
  await saveConnection("instagram", {
    details: {
      ...instagram.details,
      expiresAt: new Date(now.getTime() + (result.data.expires_in ?? 60 * 86400) * 1000).toISOString(),
      refreshedAt: now.toISOString()
    },
    secrets: { accessToken: result.data.access_token }
  });
  await addLog("connect", "The Instagram token was renewed for another 60 days.", { channel: "instagram" });
}

export type SignInOutcome =
  | { done: "connected" | "choose-page" }
  | { error: "pages" | "no-pages" | "page" | "no-instagram" };

/**
 * After a Facebook sign-in (Facebook settings, or a Login URL on Instagram settings): keeps the person's Pages and
 * their tokens, then connects the saved Page, the only Page, or asks which. For Instagram, only Pages with a linked
 * Instagram account count, and that account replaces an Instagram Login connection.
 */
export async function connectFacebookSignIn(userToken: string, forInstagram = false): Promise<SignInOutcome> {
  const channel = forInstagram ? "instagram" : "facebook";
  const pages = await managedPages(userToken);
  if (!pages.ok) {
    await addLog("connect", `Facebook Pages couldn't be listed: ${explainGraphError(pages.error)}`, {
      channel,
      level: "error"
    });
    return { error: "pages" };
  }
  const permissions = await grantedPermissions(userToken);
  const current = await getConnection("facebook");
  await saveConnection("facebook", {
    details: {
      ...current.details,
      permissions: permissions.granted,
      declined: permissions.declined,
      pages: pages.data.map((page) => ({
        id: page.id,
        name: page.name,
        instagramId: page.instagram?.id,
        instagramUsername: page.instagram?.username
      }))
    },
    secrets: {
      userToken,
      pageTokens: Object.fromEntries(pages.data.map((page) => [page.id, page.token]))
    }
  });
  if (pages.data.length === 0) return { error: "no-pages" };
  const usable = forInstagram ? pages.data.filter((page) => page.instagram) : pages.data;
  if (usable.length === 0) {
    await addLog(
      "connect",
      "Signed in, but none of the Pages has an Instagram professional account linked. Link it in the Page's settings (Linked accounts) and connect again.",
      { channel, level: "error" }
    );
    return { error: "no-instagram" };
  }
  const saved = current.details.pageId;
  const chosen =
    saved && usable.some((page) => page.id === saved) ? saved : usable.length === 1 ? usable[0]?.id : undefined;
  if (!chosen) return { done: "choose-page" };
  const problem = await choosePage(chosen, { takeInstagram: forInstagram });
  return problem ? { error: "page" } : { done: "connected" };
}
