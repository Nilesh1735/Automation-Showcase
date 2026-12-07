// Google Analytics and the Meta Pixel, with the same IDs and cookie message as the Studio site. Nothing loads
// until the visitor chooses Accept; the choice is kept in this site's own localStorage.
export type Consent = "granted" | "denied";

export const consentOpenEvent = "a9:consent-open";
export const consentKey = "a9-consent";

const gaPattern = /^G-[A-Z0-9]{4,20}$/;
const pixelPattern = /^\d{8,20}$/;

type Tracker = (...parameters: unknown[]) => void;

declare global {
  interface Window {
    gtag?: Tracker;
    fbq?: Tracker;
  }
}

export function readAnalyticsConfig(
  values: { ga?: string; pixel?: string } = {
    ga: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
    pixel: process.env.NEXT_PUBLIC_META_PIXEL_ID
  }
) {
  const ga = values.ga?.trim() ?? "";
  const pixel = values.pixel?.trim() ?? "";
  const gaId = gaPattern.test(ga) ? ga : null;
  const pixelId = pixelPattern.test(pixel) ? pixel : null;

  return { gaId, pixelId, enabled: Boolean(gaId || pixelId) };
}

export const analyticsConfig = readAnalyticsConfig();

export function readConsent(): Consent | null {
  try {
    const value = window.localStorage.getItem(consentKey);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function storeConsent(value: Consent) {
  try {
    window.localStorage.setItem(consentKey, value);
  } catch {}
}

export function trackContactClick(method: "whatsapp" | "email") {
  if (readConsent() !== "granted") return;
  window.gtag?.("event", "contact_click", { method });
  window.fbq?.("track", "Contact", { content_category: method });
}
