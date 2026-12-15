/**
 * Everything a guest reads about the welcome and the welcome offer, in one place. Each restaurant or cafe's copy of
 * TableNine can reword these lines for its own voice; the name, offer and table come from its settings.
 * Placeholders: {restaurant}, {offer}, {table}.
 */
export const dinerMessages = {
  welcomeTitle: "Welcome! You're at Table {table}.",
  welcomeBody: "Choose your dishes and order from your phone. We bring everything to your table.",
  welcomePickupTitle: "Welcome to {restaurant}!",
  welcomePickupBody:
    "Order from your phone. We'll show your order number, and tell you here when it's ready to collect.",
  welcomeOfferLabel: "First visit offer",
  welcomeOfferHow: "Add your WhatsApp number when you order to get it. It's optional.",
  offerTitle: "Welcome offer",
  numberTitle: "Your WhatsApp number (optional)",
  numberOfferLabel: "New here?",
  numberNew: "First time here? Add your WhatsApp number and get {offer}.",
  numberRegular: "Been here before? Add it to get {restaurant}'s offers and news on WhatsApp.",
  numberOptional: "It's optional. You can order without it.",
  numberButton: "Add my WhatsApp number",
  numberNotNow: "Not now",
  numberCheck: "We send a one-time code to this number on WhatsApp to check it's yours.",
  numberChecked: "Number checked.",
  offerAdded: "Number checked. Your welcome offer is added to this order.",
  offerUsedBefore: "Welcome back! The welcome offer was for your first order. Tick below to get our offers.",
  optIn: "Send me {restaurant}'s offers and news on WhatsApp or SMS. I can ask them to stop at any time.",
  discountLine: "Welcome discount",
  orderOffer: "Welcome offer: {offer}",
  orderThanks: "Thank you for ordering at {restaurant}."
} as const;

export type DinerMessage = keyof typeof dinerMessages;

const placeholder = /\{(restaurant|offer|table)\}/g;

/** Fills a message's placeholders. A missing value leaves the placeholder out rather than printing it. */
export function dinerMessage(
  key: DinerMessage,
  values: Partial<Record<"restaurant" | "offer" | "table", string>> = {}
) {
  return dinerMessages[key].replace(placeholder, (_, name: "restaurant" | "offer" | "table") => values[name] ?? "");
}

/** "in a minute", or "in about 12 minutes": when a refused visitor may try again. */
export function waitText(seconds: number) {
  const minutes = Math.ceil(Math.max(seconds, 1) / 60);
  return minutes <= 1 ? "in a minute" : `in about ${minutes} minutes`;
}

/**
 * What a visitor reads when the per-visitor limit refuses them. "person" is this browser; "network" is everyone on
 * the same Wi-Fi or mobile network, so that message never says "you".
 */
export function limitMessage(kind: "code" | "order" | "sign_in", scope: "person" | "network", seconds: number) {
  const wait = waitText(seconds);
  if (kind === "code") {
    return scope === "person"
      ? `You've asked for a lot of codes. Please try again ${wait}, or order without a number.`
      : `Lots of code requests came from this Wi-Fi or mobile network. Please try again ${wait}, or order without a number.`;
  }
  if (kind === "order") {
    return scope === "person"
      ? `You've placed a lot of orders just now. Please try again ${wait}, or ask the staff.`
      : `Lots of orders came from this Wi-Fi or mobile network just now. Please try again ${wait}, or ask the staff.`;
  }
  return `Too many sign-in tries from this network. Please try again ${wait}.`;
}
