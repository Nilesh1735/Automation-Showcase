import { ArrowRight, ChefHat, QrCode, Smartphone } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { Logo } from "@/components/Logo";
import { isDemo } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

/** Every active table, read live so a table whose QR code was replaced still links to its current code. */
async function TableLinks() {
  let tables: { label: string; code: string }[] = [];
  try {
    const { data } = await serviceClient()
      .from("dining_tables")
      .select("label, code")
      .eq("active", true)
      .order("position");
    tables = data ?? [];
  } catch {
    tables = [];
  }
  if (tables.length === 0) {
    return <p className="text-sm text-muted">No tables are open right now.</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tables.map((table) => (
        <li key={table.code}>
          <Link
            href={`/t/${table.code}`}
            className="flex min-h-12 items-center justify-center rounded-xl border border-line bg-white text-[15px] font-semibold text-ink transition-colors hover:border-ink"
          >
            Table {table.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const staffAreas = [
  ["Orders", "The kitchen board. Move each order from New to Preparing, Ready and Served."],
  ["Menu", "Add dishes, change prices and switch off what has run out."],
  ["Tables", "Add tables and print their QR codes."],
  ["Guests", "Diners who shared their WhatsApp number, and the first-visit offer."],
  ["Settings", "Restaurant name, colour, tax, and whether orders are open."]
] as const;

function StepHeading({
  icon,
  id,
  title,
  children
}: {
  icon: ReactNode;
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {icon}
      <div>
        <h2 id={id} className="text-xl font-semibold tracking-tight text-ink">
          {title}
        </h2>
        <p className="mt-1 text-[15px] leading-relaxed text-muted">{children}</p>
      </div>
    </div>
  );
}

function Walkthrough() {
  const iconClass = "mt-0.5 size-6 shrink-0 text-accent";
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-10 px-6 py-12">
      <header className="flex flex-col gap-4">
        <Logo />
        <h1 className="text-3xl font-semibold tracking-tight text-balance text-ink">
          QR table ordering for restaurants
        </h1>
        <p className="text-lg leading-snug text-muted">
          Diners scan the code on their table and order from their phone. The order lands on the kitchen board, and the
          diner follows it until it is served. They pay at the counter or online.
        </p>
        <p className="rounded-xl bg-soft px-4 py-3 text-sm leading-relaxed text-ink">
          To see it end to end, open the staff view on one screen and a table on your phone. Place an order and watch it
          arrive on the kitchen board.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/staff-view" className="btn btn-ink">
            Open the staff view
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link href="#diner" className="btn btn-ghost">
            Order from a table
          </Link>
        </div>
      </header>

      <section aria-labelledby="diner" className="flex flex-col gap-4">
        <StepHeading icon={<Smartphone className={iconClass} aria-hidden />} id="diner" title="1. Order as a diner">
          Each table opens the page its QR code leads to. Add dishes, confirm your phone number and place the order.
        </StepHeading>
        <Suspense fallback={<div className="h-12 rounded-xl bg-soft" />}>
          <TableLinks />
        </Suspense>
      </section>

      <section aria-labelledby="staff" className="flex flex-col gap-4">
        <StepHeading
          icon={<ChefHat className={iconClass} aria-hidden />}
          id="staff"
          title="2. Run it as the restaurant"
        >
          The staff view shows the portal read-only, with the kitchen board updating live. Staff sign in to change
          things: owners and managers see every area; the kitchen sees orders and the menu.
        </StepHeading>
        <ul className="card divide-y divide-line">
          {staffAreas.map(([name, text]) => (
            <li key={name} className="px-4 py-3">
              <p className="text-[15px] font-semibold text-ink">{name}</p>
              <p className="text-sm leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Link href="/staff-view" className="btn btn-ink">
            Open the staff view
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link href="/admin/login" className="btn btn-ghost">
            Staff sign-in
          </Link>
        </div>
      </section>

      <section aria-labelledby="follow">
        <StepHeading icon={<QrCode className={iconClass} aria-hidden />} id="follow" title="3. Follow the order">
          After ordering, the diner&apos;s phone shows the order and updates as the kitchen moves it along.
        </StepHeading>
      </section>
    </main>
  );
}

export default async function Home() {
  // Demo mode is a Cloudflare runtime setting, so read it per request, not at build time.
  await connection();
  if (isDemo()) return <Walkthrough />;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
      <Logo />
      <div className="flex items-start gap-3">
        <QrCode className="mt-0.5 size-6 shrink-0 text-muted" aria-hidden />
        <p className="text-lg leading-snug text-ink">Diners order by scanning the QR code on their table.</p>
      </div>
      <Link href="/admin/login" className="btn btn-ghost w-fit">
        Staff sign-in
      </Link>
    </main>
  );
}
