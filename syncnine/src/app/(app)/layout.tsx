import { signOutAction } from "@/app/actions/auth";
import { AppNav } from "@/components/AppNav";
import { Brand } from "@/components/Brand";
import { requireStaff } from "@/lib/staff";
import { readSubscription } from "@/lib/subscription";
import { pausedText, renewalBanner, stopsSending } from "@/lib/subscription-rules";
import { staffClient } from "@/lib/supabase/server";

/** The signed-in frame: the header, the menu by channel and the chosen page. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const supabase = await staffClient();
  const [{ data }, subscription] = await Promise.all([
    supabase.from("conversations").select("channel, unread").gt("unread", 0).limit(1000),
    readSubscription(true)
  ]);
  const isAdmin = staff.role !== "agent";
  const paused = subscription && stopsSending(subscription.status) ? pausedText(subscription.status) : null;
  const banner = isAdmin && !paused ? renewalBanner(subscription) : null;
  const payLink = isAdmin && subscription?.pay_url && (
    <a className="anc-button anc-button-small" href={subscription.pay_url} rel="noopener">
      Pay now
    </a>
  );
  const unread = { whatsapp: 0, instagram: 0, facebook: 0 };
  for (const row of data ?? []) unread[row.channel as keyof typeof unread] += row.unread as number;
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
              <span className="anc-pill">
                {staff.role === "owner" ? "Owner" : staff.role === "admin" ? "Admin" : "Agent"}
              </span>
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
          <AppNav unread={unread} isAdmin={isAdmin} />
          <main id="main" className="anc-social-main" tabIndex={-1}>
            {banner && (
              <div className="anc-howto" role="status">
                <p>{banner}</p>
                {payLink}
              </div>
            )}
            {paused ? (
              <div className="anc-social-view">
                <div className="anc-social-head">
                  <div>
                    <h1>{paused.title}</h1>
                    <p>{paused.text}</p>
                  </div>
                </div>
                <div className="anc-howto">
                  <p>
                    {isAdmin
                      ? subscription?.pay_url
                        ? "Pay by UPI from the payment page. Once it's confirmed, SyncNine starts again within the hour."
                        : "Ask AgentNine Studio for a payment link on WhatsApp."
                      : "Ask your SyncNine owner or admin to renew the subscription."}
                  </p>
                  {payLink}
                </div>
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
