import type { Metadata } from "next";
import { choosePageAction, disconnectFacebookAction, resubscribeAction } from "@/app/actions/social";
import { ActionForm } from "@/components/ActionForm";
import { CopyText } from "@/components/CopyText";
import { LogList } from "@/components/LogList";
import { ConnectMessage } from "@/components/setup/ConnectMessage";
import { MetaAppBox } from "@/components/setup/MetaAppBox";
import { param, Stats, ViewHead } from "@/components/ui";
import { missingFacebookPermissions } from "@/lib/connect";
import { getConnection } from "@/lib/connections";
import { facebookScopeNames, redirectUri } from "@/lib/oauth";
import { requireAdmin } from "@/lib/staff";

export const metadata: Metadata = { title: "Facebook connect and settings" };

const ghost = "anc-button anc-button-small anc-button-ghost";

export default async function Page(props: PageProps<"/facebook/settings">) {
  await requireAdmin();
  const query = await props.searchParams;
  const [facebook, app] = await Promise.all([getConnection("facebook"), getConnection("meta_app")]);
  const { details } = facebook;
  const granted = details.permissions ?? [];
  const missing = granted.length > 0 ? missingFacebookPermissions(granted) : [];
  const ready = Boolean(app.details.appId && app.secrets.appSecret);
  return (
    <div className="anc-social-view">
      <ViewHead
        title="Connect and settings"
        text="Connect the Facebook Page for Messenger, comments and posts. An Instagram account linked to the Page connects with it."
      />
      <ConnectMessage error={param(query.error)} done={param(query.done)} />
      <Stats
        label="Facebook connection"
        items={[
          ["Status", facebook.connected ? "Connected" : "Not connected"],
          ["Page", details.pageName || "None yet"],
          ["Live updates", details.subscribed ? "On" : "Off"],
          ["Missing permissions", missing.length]
        ]}
      />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="fb-connect">
          <h2 id="fb-connect">Facebook Login</h2>
          <p className="anc-field-help">
            In the Meta app, add Facebook Login for Business and paste this address under Valid OAuth Redirect URIs.
            Then sign in with a Facebook profile that has full control of the Page.
          </p>
          <CopyText label="OAuth redirect URI" value={redirectUri("facebook")} />
          <div className="anc-form-actions">
            {ready ? (
              <a className="anc-button anc-button-small" href="/api/oauth/facebook/start">
                {facebook.connected ? "Connect again" : "Connect with Facebook"}
              </a>
            ) : (
              <p className="anc-field-help">Save the App ID and App Secret below first.</p>
            )}
          </div>
          {details.pages && details.pages.length > 1 && (
            <ActionForm action={choosePageAction} submit="Use this Page" busy="Connecting...">
              <fieldset>
                <legend>Page</legend>
                {details.pages.map((page) => (
                  <label key={page.id} className="anc-check">
                    <input type="radio" name="page" value={page.id} defaultChecked={page.id === details.pageId} />
                    <span>
                      {page.name}
                      {page.instagramUsername ? `, with Instagram @${page.instagramUsername}` : ""}
                    </span>
                  </label>
                ))}
              </fieldset>
            </ActionForm>
          )}
          {facebook.connected && (
            <div className="anc-form-actions">
              <ActionForm
                action={resubscribeAction}
                className="anc-fields"
                submit="Subscribe again"
                busy="Subscribing..."
                buttonClass={ghost}
              >
                <input type="hidden" name="channel" value="facebook" />
              </ActionForm>
              <ActionForm
                action={disconnectFacebookAction}
                className="anc-fields"
                submit="Disconnect"
                buttonClass={ghost}
                confirm="Disconnect Facebook? Messenger, comments and posts stop until it's connected again."
              />
            </div>
          )}
        </section>
        <section className="anc-box" aria-labelledby="fb-permissions">
          <h2 id="fb-permissions">Permissions</h2>
          {granted.length === 0 ? (
            <p className="anc-field-help">These show after you connect.</p>
          ) : (
            <ul className="anc-permissions" aria-label="Permissions asked for">
              {Object.entries(facebookScopeNames)
                .filter(([scope]) => scope !== "business_management")
                .map(([scope, name]) => (
                  <li key={scope} className={granted.includes(scope) ? "" : "is-missing"}>
                    {name}
                    <span className="visually-hidden">{granted.includes(scope) ? ", allowed" : ", missing"}</span>
                  </li>
                ))}
            </ul>
          )}
          {missing.length > 0 && (
            <p className="anc-check-fix">
              Some permissions are missing. Press Connect again and allow all of them, or the matching features
              won&apos;t work.
            </p>
          )}
          <p className="anc-field-help">
            Replies from 24 hours to 7 days after a customer&apos;s last message go as human agent messages. Meta must
            approve Human Agent for the app (App Review, Messenger). Until then, reply within 24 hours.
          </p>
        </section>
      </div>
      <MetaAppBox show="facebook" />
      <LogList channel="facebook" area={param(query.area)} more={param(query.more)} path="/facebook/settings" />
    </div>
  );
}
