import type { Metadata } from "next";
import { disconnectInstagramAction, resubscribeAction } from "@/app/actions/social";
import { ActionForm } from "@/components/ActionForm";
import { CopyText } from "@/components/CopyText";
import { LogList } from "@/components/LogList";
import { ConnectMessage } from "@/components/setup/ConnectMessage";
import { MetaAppBox } from "@/components/setup/MetaAppBox";
import { param, Stats, ViewHead, when } from "@/components/ui";
import { getConnection } from "@/lib/connections";
import { facebookScopeNames, instagramScopeNames, redirectUri } from "@/lib/oauth";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";

export const metadata: Metadata = { title: "Instagram connect and settings" };

const ghost = "anc-button anc-button-small anc-button-ghost";

export default async function Page(props: PageProps<"/instagram/settings">) {
  await requireAdmin();
  const query = await props.searchParams;
  const [instagram, app, settings] = await Promise.all([
    getConnection("instagram"),
    getConnection("meta_app"),
    getSettings()
  ]);
  const { details } = instagram;
  const viaPage = details.login === "facebook";
  const names = viaPage ? facebookScopeNames : instagramScopeNames;
  const wanted = Object.keys(names).filter((scope) => scope.startsWith("instagram_"));
  const granted = details.permissions ?? [];
  const unified = Boolean(app.details.loginConfigId);
  const hasSecret = Boolean(app.secrets.instagramAppSecret || app.secrets.appSecret);
  const ready = hasSecret && Boolean(app.details.instagramAppId || app.details.appId || app.details.loginAppId);
  return (
    <div className="anc-social-view">
      <ViewHead
        title="Connect and settings"
        text="Connect an Instagram professional account for direct messages, comments and posts."
      />
      <ConnectMessage error={param(query.error)} done={param(query.done)} />
      <Stats
        label="Instagram connection"
        items={[
          ["Status", instagram.connected ? "Connected" : "Not connected"],
          ["Account", details.username ? `@${details.username}` : "None yet"],
          ["Connected with", instagram.connected ? (viaPage ? "Facebook Page" : "Instagram Login") : "Nothing yet"],
          ["Live updates", details.subscribed ? "On" : "Off"]
        ]}
      />
      <section className="anc-box" aria-labelledby="ig-connect">
        <h2 id="ig-connect">Connect Instagram</h2>
        <p className="anc-field-help">
          {unified
            ? "Connect signs in through your Login URL (unified login): the Facebook Page and the Instagram account linked to it connect together."
            : "Connect signs in with Instagram Login: no Facebook Page needed. To use unified login instead, paste the Login URL below."}{" "}
          Add this redirect URI in Meta first:{" "}
          {unified
            ? "as the Login URL's redirect URL (Facebook Login for Business, Valid OAuth Redirect URIs)."
            : "Instagram, API setup with Instagram login, Business login settings, OAuth redirect URIs."}
        </p>
        <CopyText label="OAuth redirect URI" value={redirectUri("instagram")} />
        <div className="anc-form-actions">
          {ready ? (
            <a className="anc-button anc-button-small" href="/api/oauth/instagram/start">
              {instagram.connected ? "Connect again" : "Connect Instagram"}
            </a>
          ) : (
            <p className="anc-field-help">Save the App ID and App Secret below first.</p>
          )}
        </div>
        {instagram.connected && !viaPage && details.expiresAt && (
          <p className="anc-field-help">
            The sign-in lasts 60 days and renews itself. Current one runs to{" "}
            {when(details.expiresAt, settings.time_zone)}.
          </p>
        )}
      </section>
      {instagram.connected && (
        <section className="anc-box" aria-labelledby="ig-status">
          <h2 id="ig-status">Permissions</h2>
          <ul className="anc-permissions" aria-label="Permissions asked for">
            {wanted.map((scope) => (
              <li key={scope} className={granted.includes(scope) ? "" : "is-missing"}>
                {names[scope]}
                <span className="visually-hidden">{granted.includes(scope) ? ", allowed" : ", missing"}</span>
              </li>
            ))}
          </ul>
          <p className="anc-field-help">
            In the Instagram app&apos;s message settings, allow connected tools to access messages, or direct messages
            won&apos;t arrive.
          </p>
          <div className="anc-form-actions">
            <ActionForm
              action={resubscribeAction}
              className="anc-fields"
              submit="Subscribe again"
              busy="Subscribing..."
              buttonClass={ghost}
            >
              <input type="hidden" name="channel" value="instagram" />
            </ActionForm>
            {!viaPage && (
              <ActionForm
                action={disconnectInstagramAction}
                className="anc-fields"
                submit="Disconnect"
                buttonClass={ghost}
                confirm="Disconnect Instagram?"
              />
            )}
          </div>
        </section>
      )}
      <MetaAppBox show="instagram" />
      <LogList channel="instagram" area={param(query.area)} more={param(query.more)} path="/instagram/settings" />
    </div>
  );
}
