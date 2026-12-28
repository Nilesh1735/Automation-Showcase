import type { Metadata } from "next";
import { changePasswordAction } from "@/app/actions/auth";
import { saveSettingsAction } from "@/app/actions/settings";
import { ActionForm } from "@/components/ActionForm";
import { ViewHead } from "@/components/ui";
import { offerPrice, rupees, upiAmount } from "@/lib/billing";
import { getSettings, offerPlacesUsed } from "@/lib/console";
import { requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Settings" };

const price = (paise: number | null) => (paise === null ? "" : upiAmount(paise).replace(/\.00$/, ""));

export default async function Page() {
  const staff = await requireStaff();
  const [settings, used] = await Promise.all([getSettings(), offerPlacesUsed()]);
  const monthly = settings.monthly_price_paise;
  const owner = staff.role === "owner";
  return (
    <div className="anc-social-view">
      <ViewHead title="Settings" text="The plan, its prices, where payments go, and your password." />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="plan">
          <h2 id="plan">Plan and payments</h2>
          <p className="anc-field-help">
            Payments go straight to this UPI ID. A personal UPI ID can&apos;t charge clients automatically or tell the
            console a payment arrived, so each renewal is a link the client pays, and you mark it paid after checking
            your UPI app. A business UPI ID can replace it here at any time.
            {!owner && " Only the owner can change these."}
          </p>
          <ActionForm action={saveSettingsAction} submit={owner ? "Save" : undefined}>
            <fieldset disabled={!owner} className="anc-fields">
              <label htmlFor="plan-name">Plan name</label>
              <input id="plan-name" name="plan_name" maxLength={40} required defaultValue={settings.plan_name} />
              <label htmlFor="monthly-price">Monthly price in rupees</label>
              <input
                id="monthly-price"
                name="monthly_price"
                inputMode="decimal"
                maxLength={20}
                defaultValue={price(settings.monthly_price_paise)}
                aria-describedby="price-help"
              />
              <label htmlFor="yearly-price">Yearly price in rupees</label>
              <input
                id="yearly-price"
                name="yearly_price"
                inputMode="decimal"
                maxLength={20}
                defaultValue={price(settings.yearly_price_paise)}
                aria-describedby="price-help"
              />
              <p id="price-help" className="anc-field-help">
                Leave a price empty to make no links for that billing. A changed price applies to new links only.
              </p>
              <label htmlFor="offer-percent">Offer: percent off the monthly price</label>
              <input
                id="offer-percent"
                name="offer_percent"
                inputMode="numeric"
                maxLength={2}
                required
                defaultValue={settings.offer_percent}
                aria-describedby="offer-help"
              />
              <label htmlFor="offer-places">Offer: number of clients who can have it</label>
              <input
                id="offer-places"
                name="offer_places"
                inputMode="numeric"
                maxLength={4}
                required
                defaultValue={settings.offer_places}
                aria-describedby="offer-help"
              />
              <p id="offer-help" className="anc-field-help">
                {used} of {settings.offer_places} places used.
                {monthly !== null &&
                  ` ${rupees(monthly)} a month becomes ${rupees(offerPrice(monthly, settings.offer_percent))}.`}{" "}
                Tick the offer on a client&apos;s page. They keep it until their subscription is cancelled. A changed
                percent applies to all of them from their next link. 0 places stops giving it to new clients.
              </p>
              <label htmlFor="upi-id">UPI ID payments go to</label>
              <input
                id="upi-id"
                name="upi_id"
                maxLength={130}
                required
                defaultValue={settings.upi_id}
                autoComplete="off"
                spellCheck={false}
              />
              <label htmlFor="payee-name">Name shown in the client&apos;s UPI app</label>
              <input
                id="payee-name"
                name="payee_name"
                maxLength={80}
                defaultValue={settings.payee_name}
                placeholder={settings.seller_name}
              />
              <p className="anc-field-help">Use the name on the bank account. Empty uses the seller name.</p>
              <label htmlFor="seller-name">Seller name on receipts</label>
              <input id="seller-name" name="seller_name" maxLength={80} required defaultValue={settings.seller_name} />
              <label htmlFor="gstin">GSTIN on receipts (optional)</label>
              <input
                id="gstin"
                name="gstin"
                maxLength={15}
                defaultValue={settings.gstin}
                autoComplete="off"
                spellCheck={false}
              />
              <label htmlFor="reminder-days">Show as due this many days before paid time ends</label>
              <input
                id="reminder-days"
                name="reminder_days"
                inputMode="numeric"
                maxLength={2}
                required
                defaultValue={settings.reminder_days}
              />
              <label htmlFor="grace-days">Grace days after paid time ends, before SyncNine pauses</label>
              <input
                id="grace-days"
                name="grace_days"
                inputMode="numeric"
                maxLength={2}
                required
                defaultValue={settings.grace_days}
              />
            </fieldset>
          </ActionForm>
        </section>
        <section className="anc-box" aria-labelledby="my-password">
          <h2 id="my-password">Your password</h2>
          <p className="anc-field-help">Signed in as {staff.email}.</p>
          <ActionForm action={changePasswordAction} submit="Change password" busy="Changing..." resetOnDone>
            <label htmlFor="current-password">Current password</label>
            <input id="current-password" name="current" type="password" required autoComplete="current-password" />
            <label htmlFor="new-password-1">New password (at least 10 characters)</label>
            <input
              id="new-password-1"
              name="password"
              type="password"
              minLength={10}
              maxLength={200}
              required
              autoComplete="new-password"
            />
            <label htmlFor="new-password-2">New password again</label>
            <input
              id="new-password-2"
              name="repeat"
              type="password"
              minLength={10}
              maxLength={200}
              required
              autoComplete="new-password"
            />
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
