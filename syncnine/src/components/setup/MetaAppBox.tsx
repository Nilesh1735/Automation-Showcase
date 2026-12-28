import { saveMetaAppAction } from "@/app/actions/meta";
import { ActionForm } from "@/components/ActionForm";
import { CopyText } from "@/components/CopyText";
import { getConnection } from "@/lib/connections";
import { randomToken } from "@/lib/crypto";
import { siteUrl } from "@/lib/env";
import { loginUrlFor } from "@/lib/meta/login-url";
import { currentWorkspace } from "@/lib/workspace";

/**
 * The Meta app's details and the webhook values to paste into Meta, shared by WhatsApp, Facebook and Instagram.
 * Instagram Login uses the App ID and secret from its Business login settings; unified login (Facebook Login for
 * Business) uses the app's own ID and secret with the configuration in Meta's Login URL.
 */
export async function MetaAppBox({ show }: { show: "whatsapp" | "facebook" | "instagram" }) {
  const app = await getConnection("meta_app");
  const callback = `${siteUrl()}/api/webhooks/meta/${await currentWorkspace()}`;
  const savedToken = app.secrets.verifyToken ?? "";
  // A strong suggestion until one is saved. It only works in Meta after Save.
  const token = savedToken || randomToken(24);
  const fields =
    show === "whatsapp"
      ? "messages, message_template_status_update"
      : show === "facebook"
        ? "messages, messaging_postbacks, message_echoes, feed"
        : "messages, messaging_postbacks, comments";
  return (
    <section className="anc-box" aria-labelledby={`meta-app-${show}`}>
      <h2 id={`meta-app-${show}`}>Meta app and webhook</h2>
      <p className="anc-field-help">
        In the Meta app, open{" "}
        {show === "whatsapp"
          ? "WhatsApp, Configuration"
          : show === "facebook"
            ? "Messenger, Settings (or Webhooks, Page)"
            : "Instagram, API setup with Instagram login, Webhooks (or Webhooks, Instagram)"}
        , paste the callback URL and verify token, then subscribe to: {fields}.
      </p>
      <div className="anc-stack">
        <CopyText label="Webhook callback URL" value={callback} />
        {savedToken && <CopyText label="Webhook verify token (saved)" value={savedToken} />}
        <ActionForm action={saveMetaAppAction} submit="Save">
          {show === "instagram" ? (
            <>
              <AppIdField
                id="instagram-app-id"
                name="instagram_app_id"
                value={app.details.instagramAppId || app.details.appId}
              />
              <SecretField
                id="instagram-app-secret"
                name="instagram_app_secret"
                saved={Boolean(app.secrets.instagramAppSecret || app.secrets.appSecret)}
                hint="From Instagram, API setup with Instagram login, Business login settings"
              />
              <LoginUrlField appId={app.details.loginAppId} configId={app.details.loginConfigId} />
            </>
          ) : (
            <>
              <AppIdField id={`${show}-app-id`} name="app_id" value={app.details.appId} />
              <SecretField
                id={`${show}-app-secret`}
                name="app_secret"
                saved={Boolean(app.secrets.appSecret || app.secrets.instagramAppSecret)}
                hint="From App settings, Basic"
              />
              {show === "facebook" && (
                <LoginUrlField appId={app.details.loginAppId} configId={app.details.loginConfigId} />
              )}
            </>
          )}
          <label htmlFor={`${show}-verify-token`}>Webhook verify token</label>
          <input
            id={`${show}-verify-token`}
            name="verify_token"
            defaultValue={token}
            minLength={6}
            maxLength={100}
            pattern="[!-~]{6,100}"
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${show}-verify-token-help`}
          />
          <p id={`${show}-verify-token-help`} className="anc-field-help">
            {savedToken
              ? "Enter this exact same value in Meta's webhook Verify Token field. Change it here if you like, then save and enter the new one in Meta too."
              : "Not saved yet: press Save first, then enter this exact same value in Meta's webhook Verify Token field. You can type your own (6 to 100 characters, no spaces)."}
          </p>
        </ActionForm>
      </div>
    </section>
  );
}

/** An App ID: numbers only. */
function AppIdField({ id, name, value }: { id: string; name: string; value?: string }) {
  return (
    <>
      <label htmlFor={id}>App ID</label>
      <input
        id={id}
        name={name}
        inputMode="numeric"
        pattern="[0-9 ]{5,30}"
        title="Numbers only"
        maxLength={30}
        defaultValue={value ?? ""}
        autoComplete="off"
      />
    </>
  );
}

/** A secret: never shown again. Left empty, the saved one stays. */
function SecretField({
  id,
  name,
  label = "App Secret",
  saved,
  hint
}: {
  id: string;
  name: string;
  label?: string;
  saved: boolean;
  hint: string;
}) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type="password"
        autoComplete="new-password"
        placeholder={saved ? "Saved. Leave empty to keep it." : hint}
      />
    </>
  );
}

/** Meta's Login URL for unified login. Shown again from the saved app and configuration; empty removes it. */
function LoginUrlField({ appId, configId }: { appId?: string; configId?: string }) {
  const saved = configId ? (appId ? loginUrlFor(appId, configId) : configId) : "";
  return (
    <>
      <label htmlFor="login-url">Login URL (optional)</label>
      <input
        id="login-url"
        name="login_url"
        inputMode="url"
        maxLength={2000}
        defaultValue={saved}
        placeholder="https://www.facebook.com/dialog/oauth?client_id=...&config_id=..."
        autoComplete="off"
        spellCheck={false}
        aria-describedby="login-url-help"
      />
      <p id="login-url-help" className="anc-field-help">
        From Facebook Login for Business, Configurations: copy the Login URL. In Facebook Login for Business, Settings,
        add the OAuth redirect URI shown on this page under Valid OAuth Redirect URIs.
      </p>
    </>
  );
}
