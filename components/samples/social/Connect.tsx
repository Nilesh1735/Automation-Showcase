"use client";

import { Check, X } from "lucide-react";
import type { Ref } from "react";
import { Pill, ViewHead, type ViewProps, when } from "@/components/samples/social/shared";
import { shortDate } from "@/lib/samples/common";
import {
  daysLeft,
  facebookPermissions,
  grantFacebookPermissions,
  missingPermissions,
  type PostChannel,
  setConnected
} from "@/lib/samples/social";

type HeadProps = ViewProps & { headingRef: Ref<HTMLHeadingElement> };

function RecentLog({ data, area }: Pick<ViewProps, "data"> & { area: PostChannel }) {
  const entries = data.log.filter((entry) => entry.area === area).slice(0, 6);
  return (
    <section className="anc-sample" aria-labelledby={`${area}-log`}>
      <h3 id={`${area}-log`}>Recent activity</h3>
      {entries.length === 0 ? (
        <p className="anc-sample-empty">Nothing yet.</p>
      ) : (
        <ol className="anc-rows anc-activity">
          {entries.map((entry) => (
            <li key={entry.id}>
              <time dateTime={entry.at}>{when(entry.at)}</time>
              <span>
                {entry.level === "error" && <Pill tone="red">Problem</Pill>} {entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function AutomationNote({ go, rules }: Pick<ViewProps, "go"> & { rules: "ig-rules" | "fb-rules" }) {
  return (
    <section className="anc-sample" aria-labelledby={`${rules}-note`}>
      <h3 id={`${rules}-note`}>Automation</h3>
      <p className="anc-field-help">
        Auto-replies to comments and messages, for every post or one post, are set on the Automation rules page.
      </p>
      <div className="anc-form-actions">
        <button type="button" className="anc-button anc-button-small anc-button-ghost" onClick={() => go(rules)}>
          Open automation rules
        </button>
      </div>
    </section>
  );
}

export function InstagramSettings({ data, update, go, headingRef }: HeadProps) {
  const account = data.accounts.instagram;
  const left = daysLeft(account.expires, new Date());
  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Connect and settings"
        text="The Instagram account this inbox uses, and when its access needs renewing."
      />
      <section className="anc-sample" aria-labelledby="ig-account">
        <div className="anc-inbox-row">
          <h3 id="ig-account">{account.label}</h3>
          <Pill tone={account.connected ? "ink" : "red"}>{account.connected ? "Connected" : "Not connected"}</Pill>
        </div>
        {account.connected ? (
          <>
            <p className="anc-field-help">
              Instagram sign-in. Access runs out on {shortDate(account.expires)}
              {left >= 0 ? `, in ${left} ${left === 1 ? "day" : "days"}` : ""}.
            </p>
            {left <= 7 && (
              <div className="anc-howto">
                <p>
                  <strong>Reconnect soon.</strong> Instagram couldn&apos;t renew access on its own. Reconnect to keep messages, comments and
                  posting working.
                </p>
              </div>
            )}
            <div className="anc-form-actions">
              <button
                type="button"
                className="anc-button anc-button-small"
                onClick={() => update((current) => setConnected(current, "instagram", true, new Date()))}
              >
                Reconnect
              </button>
              <button
                type="button"
                className="anc-button anc-button-small anc-button-ghost"
                onClick={() => update((current) => setConnected(current, "instagram", false, new Date()))}
              >
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="anc-field-help">Messages, comments and posting stop until the account is connected again.</p>
            <div className="anc-form-actions">
              <button
                type="button"
                className="anc-button anc-button-small"
                onClick={() => update((current) => setConnected(current, "instagram", true, new Date()))}
              >
                Connect the sample account
              </button>
            </div>
          </>
        )}
      </section>
      <AutomationNote go={go} rules="ig-rules" />
      <RecentLog data={data} area="instagram" />
    </div>
  );
}

export function FacebookSettings({ data, update, go, headingRef }: HeadProps) {
  const account = data.accounts.facebook;
  const missing = missingPermissions(data);
  return (
    <div className="anc-social-view">
      <ViewHead
        headingRef={headingRef}
        title="Connect and settings"
        text="The Facebook Page this inbox uses, and the permissions Facebook granted."
      />
      <section className="anc-sample" aria-labelledby="fb-page">
        <div className="anc-inbox-row">
          <h3 id="fb-page">{account.label}</h3>
          <Pill tone={account.connected ? "ink" : "red"}>{account.connected ? "Connected" : "Not connected"}</Pill>
        </div>
        {account.connected ? (
          <>
            <h4 className="anc-subhead">Permissions Facebook granted</h4>
            <ul className="anc-permissions">
              {facebookPermissions.map((permission) => {
                const granted = Boolean(account.permissions[permission]);
                return (
                  <li key={permission} className={granted ? "is-granted" : "is-missing"}>
                    {granted ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
                    <span>
                      {permission}
                      <span className="visually-hidden">{granted ? ": granted" : ": missing"}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {missing.length > 0 && (
              <div className="anc-howto is-attention">
                <p>
                  <strong>Missing: {missing.join(", ")}.</strong> Anything that needs {missing.length === 1 ? "it" : "them"} fails with a
                  Facebook permission error. Ask again and approve every permission in Facebook&apos;s window.
                </p>
                <button
                  type="button"
                  className="anc-button anc-button-small"
                  onClick={() => update((current) => grantFacebookPermissions(current, new Date()))}
                >
                  Ask for the missing permissions
                </button>
              </div>
            )}
            <div className="anc-form-actions">
              <button
                type="button"
                className="anc-button anc-button-small anc-button-ghost"
                onClick={() => update((current) => setConnected(current, "facebook", false, new Date()))}
              >
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="anc-field-help">Messenger, comments and posting stop until the Page is connected again.</p>
            <div className="anc-form-actions">
              <button
                type="button"
                className="anc-button anc-button-small"
                onClick={() => update((current) => setConnected(current, "facebook", true, new Date()))}
              >
                Connect the sample Page
              </button>
            </div>
          </>
        )}
      </section>
      <AutomationNote go={go} rules="fb-rules" />
      <RecentLog data={data} area="facebook" />
    </div>
  );
}
