/**
 * Everything a diner reads about the welcome and the welcome offer, in one place. Each restaurant's copy of TableNine
 * can reword these lines for its own voice; the name, offer and table come from the restaurant's settings.
 * Placeholders: {restaurant}, {offer}, {table}.
 */
export const dinerMessages = {
  welcomeTitle: "Welcome! You're at Table {table}.",
  welcomeBody: "Choose your dishes and order from your phone. We bring everything to your table.",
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
