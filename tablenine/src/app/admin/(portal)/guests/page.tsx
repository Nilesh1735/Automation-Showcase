import { Download } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { maskPhone } from "@/lib/core";
import { requireManager } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { OfferForm } from "./OfferForm";
import { StopOffersButton } from "./StopOffersButton";

const LIMIT = 300;

const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata"
      })
    : "";

export default function GuestsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Guests</h1>
      <Suspense fallback={<GuestsSkeleton />}>
        <Guests searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function GuestsSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="h-20 animate-pulse rounded-2xl bg-white" />
      <div className="h-56 animate-pulse rounded-2xl bg-white" />
      <div className="h-72 animate-pulse rounded-2xl bg-white" />
    </div>
  );
}

async function Guests({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireManager();
  const yesOnly = (await searchParams).show === "yes";
  const supabase = await staffClient();

  let query = supabase
    .from("guests")
    .select("id, phone, name, marketing_opt_in, opt_in_at, opt_out_at, visits, last_seen")
    .order("last_seen", { ascending: false })
    .limit(LIMIT);
  if (yesOnly) query = query.eq("marketing_opt_in", true);

  const [list, total, optedIn, offers] = await Promise.all([
    query,
    supabase.from("guests").select("id", { count: "exact", head: true }),
    supabase.from("guests").select("id", { count: "exact", head: true }).eq("marketing_opt_in", true),
    supabase
      .from("offer_campaigns")
      .select("id, message, recipients, created_at")
      .order("created_at", { ascending: false })
      .limit(10)
  ]);

  const guests = list.data ?? [];
  const totalCount = total.count ?? 0;
  const optedCount = optedIn.count ?? 0;
  const shown = yesOnly ? optedCount : totalCount;

  return (
    <>
      {(list.error || total.error || optedIn.error) && (
        <p className="rounded-xl border border-line bg-white p-3 text-sm text-nonveg" role="alert">
          Some guest details didn't load. Refresh the page to try again.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <dt className="text-sm text-muted">Guests who checked their number</dt>
          <dd className="mt-1 text-2xl font-bold">{totalCount}</dd>
        </div>
        <div className="card p-4">
          <dt className="text-sm text-muted">Said yes to offers</dt>
          <dd className="mt-1 text-2xl font-bold">{optedCount}</dd>
        </div>
      </dl>

      <section className="card p-4 sm:p-5" aria-labelledby="offer-heading">
        <h2 id="offer-heading" className="text-lg font-semibold">
          Send an offer
        </h2>
        <p className="mt-1 text-sm text-muted">
          TableNine records the offer and the list of guests who said yes. It does not send messages. Download the list
          and send the offer from your restaurant's own WhatsApp Business or SMS tool.
        </p>
        <OfferForm optedIn={optedCount} />
        <div className="mt-4 border-t border-line pt-4">
          <a href="/admin/guests/export" download className="btn btn-ghost w-full sm:w-auto">
            <Download className="size-4" aria-hidden />
            Download list (CSV)
          </a>
          <p className="mt-2 text-xs text-muted">
            Phone numbers, names and the date each guest said yes. Only guests who said yes are included.
          </p>
        </div>
        {(offers.data?.length ?? 0) > 0 && (
          <div className="mt-4 border-t border-line pt-4">
            <h3 className="text-sm font-semibold">Past offers</h3>
            <ul className="mt-2 space-y-2">
              {offers.data?.map((offer) => (
                <li key={offer.id} className="rounded-xl bg-soft p-3">
                  <p className="whitespace-pre-wrap break-words text-sm">{offer.message}</p>
                  <p className="mt-1 text-xs text-muted">
                    {date(offer.created_at)}, saved for {offer.recipients} {offer.recipients === 1 ? "guest" : "guests"}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="list-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="list-heading" className="text-lg font-semibold">
            Guest list
          </h2>
          <nav aria-label="Filter guests" className="flex gap-1">
            <Link
              href="/admin/guests"
              aria-current={yesOnly ? undefined : "page"}
              className={`flex min-h-11 items-center rounded-full px-4 text-sm font-medium ${yesOnly ? "text-muted hover:bg-white" : "bg-ink text-white"}`}
            >
              All
            </Link>
            <Link
              href="/admin/guests?show=yes"
              aria-current={yesOnly ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-full px-4 text-sm font-medium ${yesOnly ? "bg-ink text-white" : "text-muted hover:bg-white"}`}
            >
              Said yes to offers
            </Link>
          </nav>
        </div>

        {guests.length === 0 ? (
          <p className="card mt-3 p-5 text-sm text-muted">
            {yesOnly
              ? "No guests have said yes to offers yet."
              : "No guests yet. They appear here after they check their number when ordering."}
          </p>
        ) : (
          <>
            <div
              className="mt-3 hidden grid-cols-[1.2fr_1fr_0.5fr_1fr_1.5fr_1.4fr] gap-3 px-4 text-xs font-semibold text-muted md:grid"
              aria-hidden
            >
              <span>Phone</span>
              <span>Name</span>
              <span>Visits</span>
              <span>Last seen</span>
              <span>Offers</span>
              <span />
            </div>
            <ul className="mt-2 space-y-2">
              {guests.map((guest) => {
                const phone = maskPhone(guest.phone);
                return (
                  <li
                    key={guest.id}
                    className="card grid gap-2 p-4 md:grid-cols-[1.2fr_1fr_0.5fr_1fr_1.5fr_1.4fr] md:items-center md:gap-3"
                  >
                    <span className="font-semibold tabular-nums">{phone}</span>
                    <span className="min-w-0 break-words text-sm">
                      {guest.name || <span className="text-muted">No name</span>}
                    </span>
                    <span className="text-sm">
                      <span className="text-muted md:hidden">Visits: </span>
                      {guest.visits}
                    </span>
                    <span className="text-sm">
                      <span className="text-muted md:hidden">Last seen: </span>
                      {date(guest.last_seen)}
                    </span>
                    <span className="text-sm">
                      {guest.marketing_opt_in ? (
                        <span className="chip text-veg">
                          {guest.opt_in_at ? `Yes since ${date(guest.opt_in_at)}` : "Yes"}
                        </span>
                      ) : guest.opt_out_at ? (
                        <span className="chip">Stopped on {date(guest.opt_out_at)}</span>
                      ) : (
                        <span className="chip text-muted">Not asked</span>
                      )}
                    </span>
                    <div className="md:justify-self-end">
                      {guest.marketing_opt_in && <StopOffersButton guestId={guest.id} label={phone} />}
                    </div>
                  </li>
                );
              })}
            </ul>
            {shown > LIMIT && (
              <p className="mt-3 text-sm text-muted">
                Showing the {LIMIT} most recent guests. The CSV has everyone who said yes.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
