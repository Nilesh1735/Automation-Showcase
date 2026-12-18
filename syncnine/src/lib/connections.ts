import "server-only";
import { seal, unseal } from "@/lib/crypto";
import { encryptionKey } from "@/lib/env";
import type { GraphHost } from "@/lib/meta/graph";
import { serviceClient } from "@/lib/supabase/server";

export type ConnectionKind = "meta_app" | "whatsapp" | "facebook" | "instagram";

/** What staff may see about each connection. Never a token. */
/** loginAppId and loginConfigId come from Meta's Login URL (unified login); loginAppId can differ from appId. */
export type MetaAppDetails = { appId?: string; instagramAppId?: string; loginAppId?: string; loginConfigId?: string };
export type WhatsAppDetails = {
  phoneNumberId?: string;
  wabaId?: string;
  displayPhone?: string;
  verifiedName?: string;
  quality?: string;
  subscribed?: boolean;
  checkedAt?: string;
  /** The last connection checks, shown on API setup. */
  checks?: CheckResult[];
};
export type CheckResult = { name: string; state: "ok" | "warning" | "failed"; detail: string };
export type PageChoice = { id: string; name: string; instagramId?: string; instagramUsername?: string };
export type FacebookDetails = {
  pageId?: string;
  pageName?: string;
  permissions?: string[];
  declined?: string[];
  subscribed?: boolean;
  /** Pages the last Facebook sign-in could manage, for the Page picker. */
  pages?: PageChoice[];
};
export type InstagramDetails = {
  /** The professional account's id, as webhooks name it. */
  userId?: string;
  /** Instagram Login also gives an app-scoped id; webhooks may use either. */
  appScopedId?: string;
  username?: string;
  login?: "facebook" | "instagram";
  pageId?: string;
  permissions?: string[];
  subscribed?: boolean;
  /** When an Instagram Login token runs out (ISO). Facebook Login uses the Page's token, which doesn't. */
  expiresAt?: string;
  refreshedAt?: string;
};

export type MetaAppSecrets = { appSecret?: string; verifyToken?: string; instagramAppSecret?: string };
export type WhatsAppSecrets = { accessToken?: string };
export type FacebookSecrets = { pageToken?: string; userToken?: string; pageTokens?: Record<string, string> };
export type InstagramSecrets = { accessToken?: string };

type Shapes = {
  meta_app: { details: MetaAppDetails; secrets: MetaAppSecrets };
  whatsapp: { details: WhatsAppDetails; secrets: WhatsAppSecrets };
  facebook: { details: FacebookDetails; secrets: FacebookSecrets };
  instagram: { details: InstagramDetails; secrets: InstagramSecrets };
};

export type Connection<K extends ConnectionKind> = {
  kind: K;
  connected: boolean;
  details: Shapes[K]["details"];
  secrets: Shapes[K]["secrets"];
};

/** A connection with its secrets opened. Server only, after the caller's role or signature has been checked. */
export async function getConnection<K extends ConnectionKind>(kind: K): Promise<Connection<K>> {
  const db = serviceClient();
  const [{ data: row }, { data: secretRow }] = await Promise.all([
    db.from("connections").select("details, connected").eq("kind", kind).maybeSingle(),
    db.from("connection_secrets").select("sealed").eq("kind", kind).maybeSingle()
  ]);
  const secrets = secretRow?.sealed
    ? ((await unseal<Shapes[K]["secrets"]>(secretRow.sealed, encryptionKey(), kind)) ?? {})
    : {};
  return {
    kind,
    connected: Boolean(row?.connected),
    details: (row?.details ?? {}) as Shapes[K]["details"],
    secrets
  };
}

/**
 * Saves a connection. Details replace the stored ones; secrets are merged, so a field left out (an empty token box)
 * keeps the saved value. Pass `null` for a secret to remove it.
 */
export async function saveConnection<K extends ConnectionKind>(
  kind: K,
  change: {
    details?: Shapes[K]["details"];
    connected?: boolean;
    secrets?: { [P in keyof Shapes[K]["secrets"]]?: Shapes[K]["secrets"][P] | null };
  }
) {
  const db = serviceClient();
  const update: Record<string, unknown> = {};
  if (change.details) update.details = change.details;
  if (change.connected !== undefined) update.connected = change.connected;
  if (Object.keys(update).length > 0) {
    const { error } = await db.from("connections").update(update).eq("kind", kind);
    if (error) throw new Error(`Couldn't save the ${kind} connection: ${error.message}`);
  }
  if (change.secrets) {
    const current = (await getConnection(kind)).secrets as Record<string, unknown>;
    const next: Record<string, unknown> = { ...current };
    for (const [name, value] of Object.entries(change.secrets)) {
      if (value === null) delete next[name];
      else if (value !== undefined && value !== "") next[name] = value;
    }
    const sealed = await seal(next, encryptionKey(), kind);
    const { error } = await db.from("connection_secrets").upsert({ kind, sealed });
    if (error) throw new Error(`Couldn't save the ${kind} secrets: ${error.message}`);
  }
}

/** Forgets a connection's tokens and marks it disconnected (the Meta app's id and secret stay). */
export async function disconnect(kind: Exclude<ConnectionKind, "meta_app">) {
  const db = serviceClient();
  await db.from("connection_secrets").delete().eq("kind", kind);
  await db.from("connections").update({ connected: false, details: {} }).eq("kind", kind);
}

/** WhatsApp's ids and token when connected, otherwise null. */
export async function whatsappAccount() {
  const connection = await getConnection("whatsapp");
  const { phoneNumberId, wabaId } = connection.details;
  const token = connection.secrets.accessToken;
  if (!phoneNumberId || !wabaId || !token) return null;
  return { phoneNumberId, wabaId, token };
}
export type WhatsAppAccount = NonNullable<Awaited<ReturnType<typeof whatsappAccount>>>;

/** The connected Facebook Page and its token, or null. */
export async function facebookAccount() {
  const connection = await getConnection("facebook");
  const { pageId, pageName } = connection.details;
  const token = connection.secrets.pageToken;
  if (!connection.connected || !pageId || !token) return null;
  return { pageId, pageName: pageName ?? "", token, permissions: connection.details.permissions ?? [] };
}
export type FacebookAccount = NonNullable<Awaited<ReturnType<typeof facebookAccount>>>;

/**
 * The connected Instagram account: its id, the token to use and which Graph host takes it. With Facebook Login the
 * Page's token works on graph.facebook.com; with Instagram Login the account's own token works on graph.instagram.com.
 */
export async function instagramAccount() {
  const connection = await getConnection("instagram");
  const { userId, username, login, pageId } = connection.details;
  if (!connection.connected || !userId) return null;
  if (login === "instagram") {
    const token = connection.secrets.accessToken;
    if (!token) return null;
    return { userId, username: username ?? "", token, host: "instagram" as GraphHost, login, pageId: "" };
  }
  const facebook = await facebookAccount();
  if (!facebook) return null;
  return {
    userId,
    username: username ?? "",
    token: facebook.token,
    host: "facebook" as GraphHost,
    login: "facebook" as const,
    pageId: pageId ?? facebook.pageId
  };
}
export type InstagramAccount = NonNullable<Awaited<ReturnType<typeof instagramAccount>>>;

/** The Meta app's id and secrets. */
export async function metaApp() {
  const connection = await getConnection("meta_app");
  return { ...connection.details, ...connection.secrets };
}
