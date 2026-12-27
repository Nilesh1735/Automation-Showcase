"use server";

import { refresh } from "next/cache";
import { getConnection, saveConnection } from "@/lib/connections";
import { randomToken } from "@/lib/crypto";
import { done, type FormState, failed, field } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { readLoginUrl } from "@/lib/meta/login-url";
import { isVerifyToken } from "@/lib/meta/signature";
import { staffWithRole } from "@/lib/staff";
import { forgetWebhookApp } from "@/lib/webhook-app";

const numericId = /^\d{5,25}$/;

/**
 * The Meta app's ids and secrets, shared by WhatsApp, Messenger and Instagram. Each page sends only its own fields;
 * a secret box left empty keeps the saved secret.
 */
export async function saveMetaAppAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed("Only owners and admins can change connections.");
  const current = await getConnection("meta_app");
  const details = { ...current.details };
  const secrets: { appSecret?: string; instagramAppSecret?: string; verifyToken?: string } = {};
  // App IDs are only numbers; spaces from copying are dropped.
  const digits = (name: string) => field(form, name, 40).replace(/\s/g, "");
  if (form.has("app_id")) {
    const appId = digits("app_id");
    if (appId && !numericId.test(appId))
      return failed("The App ID is only numbers. Copy it from the app's dashboard (App settings, Basic).");
    details.appId = appId || undefined;
  }
  if (form.has("instagram_app_id")) {
    const instagramAppId = digits("instagram_app_id");
    if (instagramAppId && !numericId.test(instagramAppId))
      return failed(
        "The App ID is only numbers. Copy it from Instagram, API setup with Instagram login, Business login settings."
      );
    details.instagramAppId = instagramAppId || undefined;
  }
  // Unified login: Meta's Login URL names the app and the Login for Business configuration. Empty removes it.
  if (form.has("login_url")) {
    const text = field(form, "login_url", 2000);
    if (!text) {
      details.loginConfigId = undefined;
      details.loginAppId = undefined;
    } else {
      const login = readLoginUrl(text);
      if ("error" in login) return failed(login.error);
      details.loginAppId = login.appId ?? details.loginAppId;
      details.loginConfigId = login.configId;
    }
  }
  const appSecret = field(form, "app_secret", 100);
  if (appSecret) {
    if (!/^[0-9a-f]{32}$/i.test(appSecret)) return failed("The App Secret is 32 letters and numbers. Copy it again.");
    secrets.appSecret = appSecret;
  }
  const instagramSecret = field(form, "instagram_app_secret", 100);
  if (instagramSecret) {
    if (!/^[0-9a-f]{32}$/i.test(instagramSecret)) return failed("The Instagram App Secret is 32 letters and numbers.");
    secrets.instagramAppSecret = instagramSecret;
  }
  // The verify token is typed (or kept as suggested) on every setup page; empty makes a new random one.
  const typedToken = field(form, "verify_token", 200);
  if (typedToken && !isVerifyToken(typedToken))
    return failed("The verify token needs 6 to 100 characters with no spaces.");
  const verifyToken = typedToken || current.secrets.verifyToken || randomToken(24);
  const tokenChanged = verifyToken !== current.secrets.verifyToken;
  if (tokenChanged) secrets.verifyToken = verifyToken;
  try {
    await saveConnection("meta_app", { details, secrets });
    forgetWebhookApp();
  } catch {
    return failed();
  }
  await addLog(
    "connect",
    tokenChanged && current.secrets.verifyToken
      ? "The webhook verify token was changed."
      : "The Meta app settings were saved."
  );
  refresh();
  return done(
    tokenChanged
      ? "Saved. Now enter the same verify token in Meta's webhook settings and press Verify and save there."
      : "Saved."
  );
}
