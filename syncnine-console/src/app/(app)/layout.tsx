import { signOutAction } from "@/app/actions/auth";
import { Brand } from "@/components/Brand";
import { ConsoleNav } from "@/components/ConsoleNav";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

/** The signed-in frame: the header, the menu and the chosen page. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const supabase = await staffClient();
  const { count } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("status", "client_says_paid");
  return (
    <div className="anc anc-app">
      <a className="anc-skip" href="#main">
        Skip to the page
      </a>
      <header className="anc-nav">
        <div className="anc-wrap anc-nav-inner">
          <Brand />
          <div className="anc-nav-actions">
            <span className="anc-app-user">
              {staff.name}
              <span className="visually-hidden">, </span>
              <span className="anc-pill">{staff.role === "owner" ? "Owner" : "Admin"}</span>
            </span>
            <form action={signOutAction}>
              <button type="submit" className="anc-button anc-button-small anc-button-ghost">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="anc-wrap anc-app-body">
        <div className="anc-social">
          <ConsoleNav waiting={count ?? 0} />
          <main id="main" className="anc-social-main" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
