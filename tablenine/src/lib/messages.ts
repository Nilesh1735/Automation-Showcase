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
  numberNew: "Add your WhatsApp number to get it on this order.",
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
 * the same Wi-Fi or mobile network, so that message never says "you"; "place" is one QR code from that network;
 * "number" is wrong codes for one number; "busy" means the limit couldn't be checked.
 */
export function limitMessage(
  kind: "code" | "order" | "sign_in" | "verify" | "payment" | "refresh",
  scope: "person" | "network" | "place" | "number" | "busy",
  seconds: number
) {
  const wait = waitText(seconds);
  if (kind === "code") {
    if (scope === "busy") return `We can't send codes just now. Please try again ${wait}, or order without a number.`;
    if (scope === "person")
      return `You've asked for a lot of codes. Please try again ${wait}, or order without a number.`;
    if (scope === "place")
      return `Lots of code requests for this QR code came from this Wi-Fi or mobile network. Please try again ${wait}, or order without a number.`;
    return `Lots of code requests came from this Wi-Fi or mobile network. Please try again ${wait}, or order without a number.`;
  }
  if (kind === "order") {
    if (scope === "busy") return `We can't take orders here just now. Please try again ${wait}, or ask the staff.`;
    if (scope === "person")
      return `You've placed a lot of orders just now. Please try again ${wait}, or ask the staff.`;
    if (scope === "place")
      return `Lots of orders for this QR code came from this Wi-Fi or mobile network just now. Please try again ${wait}, or ask the staff.`;
    return `Lots of orders came from this Wi-Fi or mobile network just now. Please try again ${wait}, or ask the staff.`;
  }
  if (kind === "verify") {
    if (scope === "busy") return `We can't check codes just now. Please try again ${wait}, or order without a number.`;
    if (scope === "person") return `You've tried a lot of codes. Please try again ${wait}.`;
    if (scope === "number") return `Too many wrong codes for this number. Please try again ${wait}.`;
    return `Lots of code checks came from this Wi-Fi or mobile network. Please try again ${wait}.`;
  }
  if (kind === "payment") {
    if (scope === "person")
      return `Lots of tries just now. Please try again ${wait}, or show this screen to the staff.`;
    return `Lots of payment checks came from this Wi-Fi or mobile network. Please try again ${wait}, or show this screen to the staff.`;
  }
  if (scope === "busy") return `Sign-in is busy. Please try again ${wait}.`;
  return `Too many sign-in tries from this network. Please try again ${wait}.`;
}
