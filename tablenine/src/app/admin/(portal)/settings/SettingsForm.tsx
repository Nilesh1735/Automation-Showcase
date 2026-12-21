"use client";

import { startTransition, useActionState, useState } from "react";
import { type FormState, saveSettingsAction } from "@/app/admin/actions";
import { isHexColor, textOn } from "@/lib/core";
import type { Settings } from "@/lib/data";
import { VenueFields } from "./VenueFields";

const initial: FormState = { error: "" };

function Toggle({
  name,
  label,
  hint,
  defaultChecked,
  disabled
}: {
  name: string;
  label: string;
  hint?: string;
  defaultChecked: boolean;
  disabled?: boolean;
}) {
  return (
    <label className={`flex min-h-11 items-start gap-3 py-1 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        disabled={disabled}
        className="mt-1 size-5 shrink-0 accent-[var(--color-ink)]"
      />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function SettingsForm({ settings, payOnlineAvailable }: { settings: Settings; payOnlineAvailable: boolean }) {
  const [state, action, pending] = useActionState(saveSettingsAction, initial);
  const [color, setColor] = useState(settings.brand_color);
  const valid = isHexColor(color);
  const preview = valid ? color : "#D51520";

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-6"
    >
      <section className="card p-4 sm:p-5" aria-labelledby="s-restaurant">
        <h2 id="s-restaurant" className="text-lg font-semibold">
          Your restaurant or cafe
        </h2>
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="restaurant_name" className="label">
              Name
            </label>
            <input
              id="restaurant_name"
              name="restaurant_name"
              className="field"
              required
              maxLength={80}
              defaultValue={settings.restaurant_name}
            />
          </div>
          <div>
            <label htmlFor="tagline" className="label">
              Tagline
            </label>
            <input id="tagline" name="tagline" className="field" maxLength={140} defaultValue={settings.tagline} />
          </div>
          <div>
            <label htmlFor="address" className="label">
              Address
            </label>
            <textarea
              id="address"
              name="address"
              rows={2}
              className="field py-2.5"
              maxLength={200}
              defaultValue={settings.address}
            />
          </div>
          <div>
            <label htmlFor="logo_url" className="label">
              Logo link (optional)
            </label>
            <input
              id="logo_url"
              name="logo_url"
              className="field"
              type="url"
              inputMode="url"
              maxLength={500}
              defaultValue={settings.logo_url ?? ""}
              placeholder="https://"
              aria-describedby="logo-hint"
            />
            <p id="logo-hint" className="mt-1 text-sm text-muted">
              A square or wide logo on a light background works best.
            </p>
          </div>
          <div>
            <label htmlFor="review_url" className="label">
              Google review link (optional)
            </label>
            <input
              id="review_url"
              name="review_url"
              className="field"
              type="url"
              inputMode="url"
              maxLength={500}
              defaultValue={settings.review_url}
              placeholder="https://"
              aria-describedby="review-hint"
            />
            <p id="review-hint" className="mt-1 text-sm text-muted">
              Guests see a "Rate us on Google" button once their order is complete. Leave it empty to hide the button.
            </p>
          </div>
          <div>
            <label htmlFor="brand_color_hex" className="label">
              Brand colour
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                aria-label="Pick the brand colour"
                value={valid ? color.toLowerCase() : "#d51520"}
                onChange={(event) => setColor(event.target.value.toUpperCase())}
                className="size-11 shrink-0 cursor-pointer rounded-xl border border-line bg-white p-1"
              />
              <input
                id="brand_color_hex"
                name="brand_color"
                className="field max-w-40 font-mono uppercase"
                value={color}
                maxLength={7}
                onChange={(event) => setColor(event.target.value.trim())}
                aria-invalid={!valid}
                aria-describedby="color-hint"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p id="color-hint" className={`mt-1 text-xs ${valid ? "text-muted" : "text-nonveg"}`}>
              {valid
                ? "Used on the diner's buttons and highlights."
                : "Use six digits after the #, like #D51520. Until then the red default is saved."}
            </p>
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              className="btn mt-3 w-full sm:w-auto"
              style={{ backgroundColor: preview, color: textOn(preview) }}
            >
              Preview: Place order
            </button>
          </div>
        </div>
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="s-ordering">
        <h2 id="s-ordering" className="text-lg font-semibold">
          Ordering
        </h2>
        <div className="mt-3 space-y-3">
          <Toggle
            name="accepting_orders"
            label="Accepting restaurant orders"
            hint="Tables and counters. Switch off to pause their new orders."
            defaultChecked={settings.accepting_orders}
          />
          <Toggle
            name="accepting_room_orders"
            label="Accepting room orders"
            hint="Hotel rooms. Switch off to pause room service on its own."
            defaultChecked={settings.accepting_room_orders}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tax_percent" className="label">
                Tax percent
              </label>
              <input
                id="tax_percent"
                name="tax_percent"
                type="number"
                inputMode="decimal"
                min={0}
                max={50}
                step="0.01"
                className="field"
                defaultValue={settings.tax_percent}
              />
            </div>
            <div>
              <label htmlFor="tax_label" className="label">
                Tax name on the bill
              </label>
              <input
                id="tax_label"
                name="tax_label"
                className="field"
                maxLength={20}
                defaultValue={settings.tax_label}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="s-payments">
        <h2 id="s-payments" className="text-lg font-semibold">
          Payments
        </h2>
        <div className="mt-3 space-y-2">
          <Toggle
            name="pay_at_counter"
            label="Pay at the counter"
            hint="Guests pay the cashier after their meal."
            defaultChecked={settings.pay_at_counter}
          />
          <Toggle
            name="pay_online"
            label="Pay online"
            hint={
              payOnlineAvailable ? "Guests pay on their phone through Razorpay." : "Add Razorpay keys to turn this on."
            }
            defaultChecked={payOnlineAvailable && settings.pay_online}
            disabled={!payOnlineAvailable}
          />
          <p className="text-xs text-muted">Keep at least one way to pay switched on: the counter, online or UPI.</p>
          <Toggle
            name="pay_at_checkout"
            label="Hotel rooms: guests can add orders to their room bill and pay at checkout"
            defaultChecked={settings.pay_at_checkout}
          />
          <div className="grid gap-4 pt-2 sm:grid-cols-2">
            <div>
              <label htmlFor="room_rate" className="label">
                Room price per night (₹)
              </label>
              <input
                id="room_rate"
                name="room_rate"
                inputMode="decimal"
                className="field"
                defaultValue={String(settings.room_rate_paise / 100)}
                autoComplete="off"
                aria-describedby="room-rate-hint"
              />
              <p id="room-rate-hint" className="mt-1 text-sm text-muted">
                Check-in starts from this price. Staff can change it for each guest.
              </p>
            </div>
            <div>
              <label htmlFor="room_tax_percent" className="label">
                Room tax percent
              </label>
              <input
                id="room_tax_percent"
                name="room_tax_percent"
                type="number"
                inputMode="decimal"
                min={0}
                max={50}
                step="0.01"
                className="field"
                defaultValue={settings.room_tax_percent}
                aria-describedby="room-tax-hint"
              />
              <p id="room-tax-hint" className="mt-1 text-sm text-muted">
                Charged on room nights at checkout. Ask your accountant which rate applies.
              </p>
            </div>
          </div>
          <div className="pt-2">
            <label htmlFor="invoice_prefix" className="label">
              Bill number prefix
            </label>
            <input
              id="invoice_prefix"
              name="invoice_prefix"
              className="field max-w-40 uppercase"
              maxLength={4}
              defaultValue={settings.invoice_prefix}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-describedby="invoice-prefix-hint"
            />
            <p id="invoice-prefix-hint" className="mt-1 text-sm text-muted">
              Capital letters or digits, up to 4. Bills are numbered like INV/26-27/00001.
            </p>
          </div>
        </div>
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="s-venue">
        <h2 id="s-venue" className="text-lg font-semibold">
          Pay at the counter only when here
        </h2>
        <VenueFields
          lat={settings.venue_lat}
          lng={settings.venue_lng}
          radius={settings.venue_radius_m}
          areas={settings.venue_areas}
        />
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="s-upi">
        <h2 id="s-upi" className="text-lg font-semibold">
          UPI payments
        </h2>
        <div className="mt-3 space-y-4">
          <Toggle
            name="pay_upi"
            label="Let guests pay by UPI"
            hint="Guests scan your UPI QR or open their UPI app, then tap I've paid. Check your UPI app before you mark the order paid."
            defaultChecked={settings.pay_upi}
          />
          <div>
            <label htmlFor="upi_id" className="label">
              UPI ID
            </label>
            <input
              id="upi_id"
              name="upi_id"
              className="field"
              maxLength={100}
              defaultValue={settings.upi_id ?? ""}
              placeholder="name@bank"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="upi-id-hint"
            />
            <p id="upi-id-hint" className="mt-1 text-sm text-muted">
              The UPI ID payments go to. Guests see it on the payment screen.
            </p>
          </div>
          <div>
            <label htmlFor="upi_name" className="label">
              Payee name
            </label>
            <input
              id="upi_name"
              name="upi_name"
              className="field"
              maxLength={60}
              defaultValue={settings.upi_name}
              placeholder={settings.restaurant_name}
              aria-describedby="upi-name-hint"
            />
            <p id="upi-name-hint" className="mt-1 text-sm text-muted">
              The name guests see in their UPI app. Leave it empty to use your restaurant or cafe's name.
            </p>
          </div>
          <div>
            <label htmlFor="gstin" className="label">
              GSTIN (optional)
            </label>
            <input
              id="gstin"
              name="gstin"
              className="field font-mono uppercase"
              maxLength={15}
              defaultValue={settings.gstin ?? ""}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="gstin-hint"
            />
            <p id="gstin-hint" className="mt-1 text-sm text-muted">
              Printed on guests' bills, which then read Tax invoice.
            </p>
          </div>
        </div>
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="s-welcome">
        <h2 id="s-welcome" className="text-lg font-semibold">
          Welcome offer
        </h2>
        <div className="mt-3 space-y-3">
          <Toggle
            name="welcome_offer_enabled"
            label="Show a welcome offer"
            hint="New guests get it on their first order when they add their WhatsApp number."
            defaultChecked={settings.welcome_offer_enabled}
          />
          <div>
            <label htmlFor="welcome_offer" className="label">
              Offer text
            </label>
            <input
              id="welcome_offer"
              name="welcome_offer"
              className="field"
              maxLength={120}
              defaultValue={settings.welcome_offer}
            />
          </div>
          <div>
            <label htmlFor="welcome_discount_percent" className="label">
              Discount on the first order (%)
            </label>
            <input
              id="welcome_discount_percent"
              name="welcome_discount_percent"
              className="field max-w-32"
              type="number"
              inputMode="numeric"
              min={0}
              max={50}
              step={1}
              defaultValue={settings.welcome_discount_percent}
              aria-describedby="welcome_discount_hint"
            />
            <p id="welcome_discount_hint" className="mt-1 text-sm text-muted">
              Taken off the items before tax. Use 0 for an offer the staff hand over, like a free starter.
            </p>
          </div>
        </div>
      </section>

      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      {state.done && (
        <p className="text-sm text-veg" role="status">
          {state.done}
        </p>
      )}
      <button type="submit" className="btn btn-ink w-full sm:w-auto" disabled={pending}>
        {pending ? "Saving..." : "Save settings"}
      </button>
    </form>
  );
}
