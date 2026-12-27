import type { ClientRow } from "@/lib/console";

export type Offer = { percent: number; places: number; used: number };

/** The client's details, shared by the add form and the client page. */
export function ClientFields({ client, offer }: { client?: ClientRow; offer: Offer }) {
  const id = client ? `client-${client.id}` : "new-client";
  const has = client?.offer ?? false;
  const cancelled = Boolean(client?.cancelled_at);
  const full = offer.used >= offer.places;
  return (
    <>
      <label htmlFor={`${id}-name`}>Business name</label>
      <input id={`${id}-name`} name="name" maxLength={120} required defaultValue={client?.name} autoComplete="off" />
      <label htmlFor={`${id}-contact`}>Contact person</label>
      <input
        id={`${id}-contact`}
        name="contact_name"
        maxLength={120}
        defaultValue={client?.contact_name}
        autoComplete="off"
      />
      <label htmlFor={`${id}-phone`}>WhatsApp number, with country code</label>
      <input
        id={`${id}-phone`}
        name="phone"
        type="tel"
        inputMode="tel"
        maxLength={30}
        defaultValue={client?.phone}
        placeholder="91 98765 43210"
        autoComplete="off"
      />
      <label htmlFor={`${id}-email`}>Email</label>
      <input
        id={`${id}-email`}
        name="email"
        type="email"
        maxLength={254}
        defaultValue={client?.email}
        autoComplete="off"
      />
      <label htmlFor={`${id}-site`}>Their copy&apos;s address</label>
      <input
        id={`${id}-site`}
        name="site_url"
        maxLength={200}
        defaultValue={client?.site_url}
        placeholder="https://crm.example.com"
        autoComplete="off"
      />
      <label htmlFor={`${id}-cycle`}>Billing</label>
      <select id={`${id}-cycle`} name="cycle" defaultValue={client?.cycle ?? "monthly"}>
        <option value="monthly">Monthly</option>
        <option value="yearly">Yearly</option>
      </select>
      <label className="anc-check" htmlFor={`${id}-offer`}>
        <input
          id={`${id}-offer`}
          name="offer"
          type="checkbox"
          defaultChecked={has}
          disabled={!has && (full || cancelled)}
          aria-describedby={`${id}-offer-help`}
        />
        Offer: {offer.percent}% off the monthly price
      </label>
      <p id={`${id}-offer-help`} className="anc-field-help">
        {offer.used} of {offer.places} places used.{" "}
        {cancelled
          ? "Reopen the subscription first."
          : full && !has
            ? "Every place is taken."
            : "Applies to new payment links until the subscription is cancelled."}
      </p>
      <label htmlFor={`${id}-free`}>Free until (optional)</label>
      <input id={`${id}-free`} name="free_until" type="date" defaultValue={client?.free_until ?? ""} />
      {client && (
        <>
          <label htmlFor={`${id}-paid`}>Paid until</label>
          <input id={`${id}-paid`} name="paid_until" type="date" defaultValue={client.paid_until ?? ""} />
          <p className="anc-field-help">
            Set by Mark paid. Change it only to correct a mistake or to record a payment made another way.
          </p>
        </>
      )}
      <label htmlFor={`${id}-notes`}>Notes</label>
      <textarea id={`${id}-notes`} name="notes" maxLength={2000} rows={3} defaultValue={client?.notes} />
    </>
  );
}
