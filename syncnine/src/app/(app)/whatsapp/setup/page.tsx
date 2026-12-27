import type { Metadata } from "next";
import {
  disconnectWhatsAppAction,
  optInAgainAction,
  optOutAction,
  saveAwayAction,
  saveOptInAction,
  saveWhatsAppAction,
  subscribeWhatsAppAction,
  whatsappChecksAction
} from "@/app/actions/whatsapp";
import { ActionForm } from "@/components/ActionForm";
import { LogList } from "@/components/LogList";
import { MetaAppBox } from "@/components/setup/MetaAppBox";
import { Empty, param, Stats, ViewHead, when } from "@/components/ui";
import { getConnection } from "@/lib/connections";
import { timeZones, weekDays } from "@/lib/domain";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "WhatsApp API setup" };

const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function Page(props: PageProps<"/whatsapp/setup">) {
  await requireAdmin();
  const query = await props.searchParams;
  const [connection, settings, supabase] = await Promise.all([getConnection("whatsapp"), getSettings(), staffClient()]);
  const { details } = connection;
  const now = new Date();
  const [{ data: optedOut }, optedOutCount, optedInCount] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, external_id, name")
      .eq("channel", "whatsapp")
      .eq("opted_out", true)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("channel", "whatsapp")
      .eq("opted_out", true),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("channel", "whatsapp")
      .eq("opted_in", true)
  ]);

  return (
    <div className="anc-social-view">
      <ViewHead
        title="API setup"
        text="Connect the WhatsApp number, check the connection, and set opt-outs and the away message."
      />
      <Stats
        label="WhatsApp connection"
        items={[
          ["Status", connection.connected ? "Connected" : "Not connected"],
          ["Number", details.displayPhone || "None yet"],
          ["Quality", details.quality ? details.quality.toLowerCase() : "Unknown"],
          ["Opted out", optedOutCount.count ?? 0]
        ]}
      />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="wa-connection">
          <h2 id="wa-connection">WhatsApp Cloud API</h2>
          <p className="anc-field-help">
            From the Meta app, open WhatsApp, API Setup. Use a permanent system user token with
            whatsapp_business_messaging and whatsapp_business_management. The token is stored encrypted and never shown
            again.
          </p>
          <ActionForm
            action={saveWhatsAppAction}
            submit={connection.connected ? "Save and check" : "Connect"}
            busy="Checking with Meta..."
          >
            <label htmlFor="wa-token">Access token</label>
            <input
              id="wa-token"
              name="access_token"
              type="password"
              autoComplete="new-password"
              placeholder={connection.secrets.accessToken ? "Saved. Leave empty to keep it." : "System user token"}
            />
            <label htmlFor="wa-phone-id">Phone Number ID</label>
            <input
              id="wa-phone-id"
              name="phone_number_id"
              inputMode="numeric"
              defaultValue={details.phoneNumberId ?? ""}
              autoComplete="off"
              required
            />
            <label htmlFor="wa-waba-id">WhatsApp Business Account ID</label>
            <input
              id="wa-waba-id"
              name="waba_id"
              inputMode="numeric"
              defaultValue={details.wabaId ?? ""}
              autoComplete="off"
              required
            />
          </ActionForm>
          {connection.connected && (
            <div className="anc-form-actions">
              <ActionForm
                action={subscribeWhatsAppAction}
                className="anc-fields"
                submit="Subscribe again"
                buttonClass="anc-button anc-button-small anc-button-ghost"
                busy="Subscribing..."
              />
              <ActionForm
                action={disconnectWhatsAppAction}
                className="anc-fields"
                submit="Disconnect"
                buttonClass="anc-button anc-button-small anc-button-ghost"
                confirm="Disconnect WhatsApp? Messages stop until it's connected again."
              />
            </div>
          )}
        </section>
        <section className="anc-box" aria-labelledby="wa-checks">
          <h2 id="wa-checks">Connection checks</h2>
          <p className="anc-field-help">
            {details.checkedAt
              ? `Last run ${when(details.checkedAt, settings.time_zone, now)}.`
              : "Run the checks after connecting."}
          </p>
          {details.checks && details.checks.length > 0 && (
            <ul className="anc-rows anc-checks">
              {details.checks.map((check) => (
                <li
                  key={check.name}
                  className={check.state === "failed" ? "is-failed" : check.state === "warning" ? "is-warning" : ""}
                >
                  <strong>
                    {check.name}: {check.state === "ok" ? "OK" : check.state === "warning" ? "Check this" : "Failed"}
                  </strong>
                  {check.state === "ok" ? (
                    <span>{check.detail}</span>
                  ) : (
                    <span className="anc-check-fix">{check.detail}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={whatsappChecksAction} className="anc-fields" submit="Run the checks" busy="Checking..." />
        </section>
      </div>
      <MetaAppBox show="whatsapp" />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="wa-optout">
          <h2 id="wa-optout">Opt-in and opt-out</h2>
          <p className="anc-field-help">
            Customers who reply STOP or UNSUBSCRIBE get no more messages until they reply START. Anyone who writes to
            you counts as opted in ({optedInCount.count ?? 0} so far).
          </p>
          <ActionForm action={saveOptInAction} submit="Save">
            <label className="anc-check" htmlFor="opt-in-only">
              <input id="opt-in-only" type="checkbox" name="opt_in_only" defaultChecked={settings.opt_in_only} />
              <span>Send templates and campaigns only to people who opted in</span>
            </label>
          </ActionForm>
          <ActionForm action={optOutAction} submit="Add to the opt-out list" resetOnDone>
            <label htmlFor="opt-out-phone">Number with country code</label>
            <input id="opt-out-phone" name="phone" inputMode="tel" placeholder="919876543210" autoComplete="off" />
          </ActionForm>
          {(optedOut ?? []).length === 0 ? (
            <Empty>Nobody has opted out.</Empty>
          ) : (
            <ul className="anc-rows">
              {(optedOut ?? []).map((contact) => (
                <li key={contact.id}>
                  <span>
                    +{contact.external_id} {contact.name && <span className="anc-table-sub">{contact.name}</span>}
                  </span>
                  <ActionForm
                    action={optInAgainAction}
                    className="anc-row-actions"
                    submit="Take off the list"
                    buttonClass="anc-button anc-button-small anc-button-ghost"
                    confirm="Only do this if the customer asked to hear from you again. Take them off the list?"
                  >
                    <input type="hidden" name="contact" value={contact.id} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          {(optedOutCount.count ?? 0) > 0 && (
            <a className="anc-button anc-button-small anc-button-ghost" href="/api/export/opt-outs" download>
              Download the list (CSV)
            </a>
          )}
        </section>
        <section className="anc-box" aria-labelledby="wa-away">
          <h2 id="wa-away">Away message</h2>
          <p className="anc-field-help">Sent outside these hours, at most once every 12 hours to each customer.</p>
          <ActionForm action={saveAwayAction} submit="Save">
            <label className="anc-check" htmlFor="away-on">
              <input id="away-on" type="checkbox" name="away_on" defaultChecked={settings.away_on} />
              <span>Send the away message</span>
            </label>
            <label htmlFor="away-text">Message</label>
            <textarea
              id="away-text"
              name="away_text"
              rows={3}
              maxLength={1000}
              defaultValue={settings.away_text}
              placeholder="Thanks for your message. We reply between 9 am and 6 pm."
            />
            <label htmlFor="away-zone">Time zone</label>
            <select id="away-zone" name="time_zone" defaultValue={settings.time_zone}>
              {timeZones(settings.time_zone).map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <fieldset className="anc-hours">
              <legend>Opening hours</legend>
              {weekDays.map((day, index) => {
                const hours = settings.away_hours[index];
                return (
                  <div key={day} className="anc-hours-row">
                    <label className="anc-check" htmlFor={`open-${index}`}>
                      <input id={`open-${index}`} type="checkbox" name={`open_${index}`} defaultChecked={hours?.open} />
                      <span>{day}</span>
                    </label>
                    <input
                      type="time"
                      name={`from_${index}`}
                      defaultValue={hours?.from ?? "09:00"}
                      aria-label={`${dayNames[index]} opens`}
                    />
                    <span aria-hidden="true">to</span>
                    <input
                      type="time"
                      name={`to_${index}`}
                      defaultValue={hours?.to ?? "18:00"}
                      aria-label={`${dayNames[index]} closes`}
                    />
                  </div>
                );
              })}
            </fieldset>
          </ActionForm>
        </section>
      </div>
      <LogList channel="whatsapp" area={param(query.area)} more={param(query.more)} path="/whatsapp/setup" />
    </div>
  );
}
