import type { Metadata } from "next";
import Link from "next/link";
import { addClientAction } from "@/app/actions/clients";
import { ActionForm } from "@/components/ActionForm";
import { ClientFields } from "@/components/ClientFields";
import { Empty, Pill, param, ViewHead, when } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { cycleNames, dateLabel, type SubscriptionStatus, statusNames, statusTone } from "@/lib/billing";
import { type ClientRow, clientColumns, getSettings, offerPlacesUsed, timeZone } from "@/lib/console";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Clients" };

const filters: [string, string, SubscriptionStatus[]][] = [
  ["all", "All", []],
  ["active", "Active", ["active", "due"]],
  ["trial", "Free period", ["trial"]],
  ["due", "Due soon", ["due"]],
  ["overdue", "Overdue", ["overdue"]],
  ["stopped", "Paused or expired", ["paused", "expired", "unpaid"]],
  ["cancelled", "Cancelled", ["cancelled"]]
];

export default async function Page(props: PageProps<"/clients">) {
  await requireStaff();
  const query = await props.searchParams;
  const show = filters.find(([id]) => id === param(query.show)) ?? filters[0];
  const search = param(query.q).trim().slice(0, 80);
  const supabase = await staffClient();
  let request = supabase.from("client_overview").select(clientColumns).order("name").limit(500);
  if (show?.[2].length) request = request.in("status", show[2]);
  if (search) request = request.ilike("name", `%${search.replace(/[\\%_]/g, (match) => `\\${match}`)}%`);
  const [{ data, error }, settings, used] = await Promise.all([request, getSettings(), offerPlacesUsed()]);
  mustAnswer({ error });
  const clients = (data ?? []) as ClientRow[];
  const now = new Date();
  const linkFor = (id: string) => {
    const params = new URLSearchParams();
    if (id !== "all") params.set("show", id);
    if (search) params.set("q", search);
    const text = params.toString();
    return text ? `/clients?${text}` : "/clients";
  };

  return (
    <div className="anc-social-view">
      <ViewHead
        title="Clients"
        text="Every business with a SyncNine copy, their subscription, and when they last paid."
        actions={
          <a className="anc-button anc-button-small" href="#add-client">
            Add a client
          </a>
        }
      />
      <div className="anc-table-tools">
        <nav className="anc-filters" aria-label="Show clients">
          {filters.map(([id, label]) => (
            <Link
              key={id}
              className={`anc-button anc-button-small${show?.[0] === id ? "" : " anc-button-ghost"}`}
              href={linkFor(id)}
              aria-current={show?.[0] === id ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <form className="anc-table-search anc-fields" action="/clients">
          {show?.[0] !== "all" && <input type="hidden" name="show" value={show?.[0]} />}
          <label className="visually-hidden" htmlFor="client-search">
            Search clients by name
          </label>
          <input id="client-search" name="q" type="search" defaultValue={search} placeholder="Search by name" />
          <button type="submit" className="anc-button anc-button-small anc-button-ghost">
            Search
          </button>
        </form>
      </div>
      <section className="anc-table-card" aria-labelledby="client-list">
        <h2 id="client-list" className="visually-hidden">
          Clients
        </h2>
        {clients.length === 0 ? (
          <Empty>
            {search || show?.[0] !== "all" ? "No clients match." : "No clients yet. Add the first one below."}
          </Empty>
        ) : (
          <div className="anc-table-wrap">
            <table className="anc-table anc-social-table">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Status</th>
                  <th scope="col">Billing</th>
                  <th scope="col">Covered until</th>
                  <th scope="col">Last payment</th>
                  <th scope="col">Copy checked in</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link className="anc-inline-link" href={`/clients/${item.id}`}>
                        {item.name}
                      </Link>
                      {(item.contact_name || item.site_url) && (
                        <span className="anc-table-sub">
                          {[item.contact_name, item.site_url.replace(/^https:\/\//, "")].filter(Boolean).join(", ")}
                        </span>
                      )}
                    </th>
                    <td>
                      <Pill tone={statusTone(item.status)}>{statusNames[item.status]}</Pill>
                    </td>
                    <td>
                      {cycleNames[item.cycle]}
                      {item.offer && <span className="anc-table-sub">{settings.offer_percent}% off</span>}
                    </td>
                    <td>{dateLabel(item.covered_until) || "Not paid yet"}</td>
                    <td>{item.last_paid_at ? when(item.last_paid_at, timeZone, now) : "None yet"}</td>
                    <td>
                      {!item.has_licence
                        ? "No key yet"
                        : item.licence_checked_at
                          ? when(item.licence_checked_at, timeZone, now)
                          : "Not yet"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {clients.length >= 500 && <p className="anc-field-help">Showing the first 500. Search to find the others.</p>}
      </section>
      <section className="anc-box" aria-labelledby="add-client">
        <h2 id="add-client">Add a client</h2>
        <p className="anc-field-help">
          Add the business, then make a payment link and a licence key on its page. Give a free period by setting its
          end date; leave it empty to start from the first payment.
        </p>
        <ActionForm action={addClientAction} submit="Add client" busy="Adding...">
          <ClientFields offer={{ percent: settings.offer_percent, places: settings.offer_places, used }} />
        </ActionForm>
      </section>
    </div>
  );
}
