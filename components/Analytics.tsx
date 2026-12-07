"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { analyticsConfig, type Consent, consentOpenEvent, readConsent, storeConsent, trackContactClick } from "@/lib/analytics";
import { studioPrivacyUrl } from "@/lib/studio";

const { gaId, pixelId, enabled } = analyticsConfig;

const gaInit = gaId
  ? `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('consent','default',{ad_storage:'granted',ad_user_data:'granted',ad_personalization:'granted',analytics_storage:'granted'});gtag('config','${gaId}');`
  : "";

const pixelInit = pixelId
  ? `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`
  : "";

export function Analytics() {
  const pathname = usePathname();
  const [consent, setConsent] = useState<Consent | null>(null);
  const [asking, setAsking] = useState(false);
  const firstPath = useRef(true);

  useEffect(() => {
    if (!enabled) return;
    const stored = readConsent();
    setConsent(stored);
    setAsking(stored === null);
    const reopen = () => setAsking(true);
    window.addEventListener(consentOpenEvent, reopen);
    return () => window.removeEventListener(consentOpenEvent, reopen);
  }, []);

  useEffect(() => {
    if (!pathname || consent !== "granted") return;
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    window.fbq?.("track", "PageView");
  }, [pathname, consent]);

  useEffect(() => {
    if (consent !== "granted") return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a");
      if (link?.href.startsWith("https://wa.me/")) trackContactClick("whatsapp");
      else if (link?.href.startsWith("mailto:")) trackContactClick("email");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [consent]);

  if (!enabled) return null;

  const choose = (value: Consent) => {
    const withdrawn = consent === "granted" && value === "denied";
    storeConsent(value);
    setConsent(value);
    setAsking(false);
    // Scripts that already ran can't be unloaded, so a withdrawal starts the page again without them.
    if (withdrawn) window.location.reload();
  };

  return (
    <>
      {consent === "granted" && gaId ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
          <Script id="ga4-init" strategy="afterInteractive">
            {gaInit}
          </Script>
        </>
      ) : null}
      {consent === "granted" && pixelId ? (
        <Script id="meta-pixel-init" strategy="afterInteractive">
          {pixelInit}
        </Script>
      ) : null}
      {asking ? (
        <section aria-label="Cookie choices" className="anc-consent">
          <p>
            May we use analytics and advertising cookies to see which pages and ads bring enquiries? Nothing loads unless you accept. The{" "}
            <a href={`${studioPrivacyUrl}#cookies-and-tracking`}>privacy notice</a> has the details.
          </p>
          <div className="anc-consent-actions">
            <button className="anc-button" onClick={() => choose("granted")} type="button">
              Accept
            </button>
            <button className="anc-button anc-button-ghost" onClick={() => choose("denied")} type="button">
              No thanks
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}

export function CookieChoicesButton() {
  if (!enabled) return null;

  return (
    <button className="anc-footer-choice" onClick={() => window.dispatchEvent(new Event(consentOpenEvent))} type="button">
      Cookie choices
    </button>
  );
}
