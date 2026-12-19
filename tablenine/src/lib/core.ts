/**
 * Pure rules shared by the server and the tests: money, phone numbers, order totals and validation.
 * No network, no database.
 */

const wholeRupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

/** 25050 paise → "₹250.50"; whole rupees drop the decimals. */
export function formatPaise(paise: number) {
  return (paise % 100 === 0 ? wholeRupees : withPaise).format(paise / 100);
}

/** "250.50" or "250" typed by staff → 25050 paise, or null when it isn't a price. */
export function parseRupees(input: string) {
  const text = input.replace(/[₹,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const [whole = "0", fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** An Indian mobile number as +91XXXXXXXXXX, or null. Accepts spaces, dashes and a leading +91, 91 or 0. */
export function normaliseIndianMobile(input: string) {
  let digits = input.replace(/[\s()-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

/** "+919876543210" → "+91 98•••••210" for staff screens. */
export function maskPhone(phone: string) {
  const digits = phone.replace(/^\+91/, "");
  if (digits.length !== 10) return phone;
  return `+91 ${digits.slice(0, 2)}•••••${digits.slice(7)}`;
}

/** A choice on a dish, such as size or milk: pick one option, or any number of them, each adding to the price. */
export type ChoiceGroup = {
  name: string;
  pick: "one" | "any";
  required: boolean;
  options: { name: string; price_paise: number }[];
};
export type CartChoice = { group: string; option: string };
export type CartLine = { itemId: string; quantity: number; choices?: CartChoice[] };
export type PricedItem = {
  id: string;
  name: string;
  veg: boolean;
  price_paise: number;
  available: boolean;
  choices?: unknown;
};
export type PricedLine = {
  menu_item_id: string;
  name: string;
  veg: boolean;
  unit_price_paise: number;
  quantity: number;
  choices: string;
};

export const maxLineQuantity = 50;
/** Units in one order, across every line: enough for a big table, small enough to stop absurd junk orders. */
export const maxOrderUnits = 50;
export const orderUnitsText = `You can order up to ${maxOrderUnits} items at a time. For a bigger order, please ask the staff.`;
export const maxLines = 40;
/** The longest choices text an order line can store (order_items.choices). */
export const maxChoicesLength = 300;
export const maxChoiceGroups = 6;
export const maxChoiceOptions = 12;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** A dish's choices as stored, read defensively: anything malformed is dropped rather than shown. */
export function readChoices(value: unknown): ChoiceGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: ChoiceGroup[] = [];
  for (const raw of value.slice(0, maxChoiceGroups)) {
    if (!raw || typeof raw !== "object") continue;
    const group = raw as Record<string, unknown>;
    const name = text(group.name).trim();
    if (!name || !Array.isArray(group.options)) continue;
    const options = group.options
      .slice(0, maxChoiceOptions)
      .map((option) => option as Record<string, unknown> | null)
      .filter((option): option is Record<string, unknown> => Boolean(option && typeof option === "object"))
      .map((option) => ({ name: text(option.name).trim(), price_paise: Number(option.price_paise) }))
      .filter((option) => option.name && Number.isInteger(option.price_paise) && option.price_paise >= 0);
    if (options.length === 0) continue;
    groups.push({ name, pick: group.pick === "any" ? "any" : "one", required: group.required === true, options });
  }
  return groups;
}

/**
 * Staff type choices one group per line: "Size: Regular, Large +40". A group is pick-one and required unless marked
 * "(optional)" (pick one or none) or "(any)" (pick any number, or none). Prices are in rupees.
 */
export function parseChoicesText(input: string): { ok: true; value: ChoiceGroup[] } | { ok: false; error: string } {
  const lines = input
    .split(/\r?\n/)
    .map((line) => cleanText(line, 400))
    .filter(Boolean);
  if (lines.length > maxChoiceGroups) return { ok: false, error: `Use at most ${maxChoiceGroups} lines of choices.` };
  const groups: ChoiceGroup[] = [];
  for (const [index, line] of lines.entries()) {
    const where = `Choices line ${index + 1}`;
    const colon = line.indexOf(":");
    if (colon < 0) return { ok: false, error: `${where}: write it like "Size: Regular, Large +40".` };
    const head = line.slice(0, colon).trim();
    const marker = /\((any|optional)\)\s*$/i.exec(head)?.[1]?.toLowerCase();
    const name = head.replace(/\((any|optional)\)\s*$/i, "").trim();
    if (!name || name.length > 40) return { ok: false, error: `${where}: give the choice a name of up to 40 letters.` };
    if (groups.some((group) => group.name.toLowerCase() === name.toLowerCase()))
      return { ok: false, error: `${where}: "${name}" is already used.` };
    const parts = line
      .slice(colon + 1)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0 || parts.length > maxChoiceOptions)
      return { ok: false, error: `${where}: list 1 to ${maxChoiceOptions} options, separated by commas.` };
    const options: ChoiceGroup["options"] = [];
    for (const part of parts) {
      const priced = /^(.*?)\s*\+\s*₹?\s*([\d.,]+)$/.exec(part);
      const optionName = (priced ? priced[1] : part)?.trim() ?? "";
      const price = priced ? parseRupees(priced[2] ?? "") : 0;
      if (!optionName || optionName.length > 40)
        return { ok: false, error: `${where}: each option needs a name of up to 40 letters.` };
      if (price === null || price > 1_000_000 || (!priced && /\+|-\s*₹?\s*\d/.test(part)))
        return { ok: false, error: `${where}: write extra prices like "Large +40".` };
      if (options.some((option) => option.name.toLowerCase() === optionName.toLowerCase()))
        return { ok: false, error: `${where}: "${optionName}" is listed twice.` };
      options.push({ name: optionName, price_paise: price });
    }
    groups.push({ name, pick: marker === "any" ? "any" : "one", required: !marker, options });
  }
  return { ok: true, value: groups };
}

/** The same choices back as the text staff edit. */
export function choicesToText(groups: ChoiceGroup[]) {
  return groups
    .map((group) => {
      const marker = group.pick === "any" ? " (any)" : group.required ? "" : " (optional)";
      const options = group.options.map((option) =>
        option.price_paise > 0 ? `${option.name} +${(option.price_paise / 100).toString()}` : option.name
      );
      return `${group.name}${marker}: ${options.join(", ")}`;
    })
    .join("\n");
}

export type ResolvedChoices = { extra: number; summary: string; key: string };

/** Between choice groups in a summary: "Size: Large · Milk: Oat · Extras: Extra shot, Caramel". */
export const choiceGroupSeparator = " · ";

/** A summary split back into its groups, one per line on a ticket. */
export function choiceLines(summary: string) {
  return summary
    .split(choiceGroupSeparator)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Text cut to `max` code points (what the database counts) at a whole character, ending in "…" when cut. */
export function fitText(value: string, max: number) {
  if (Array.from(value).length <= max) return value;
  const pieces = graphemes ? Array.from(graphemes.segment(value), (piece) => piece.segment) : Array.from(value);
  let length = 0;
  let cut = "";
  for (const piece of pieces) {
    length += Array.from(piece).length;
    if (length > max - 1) break;
    cut += piece;
  }
  return `${cut.trimEnd()}…`;
}

/**
 * Checks a guest's picks against a dish's choices: every pick must exist, a pick-one group takes at most one, and a
 * required group at least one. Returns the price the picks add, the text the kitchen reads, and a key that is the
 * same for the same picks in any order. Null when the picks don't fit the dish (for example after the menu changed).
 * The text names each group, because options repeat across groups ("Regular" size and "Regular" milk), and is cut
 * to what an order line can store.
 */
export function resolveChoices(groups: ChoiceGroup[], picks: CartChoice[] = []): ResolvedChoices | null {
  const chosen = groups.map(() => new Set<number>());
  for (const pick of picks) {
    const groupIndex = groups.findIndex((group) => group.name === pick.group);
    const group = groups[groupIndex];
    const optionIndex = group ? group.options.findIndex((option) => option.name === pick.option) : -1;
    if (!group || optionIndex < 0) return null;
    chosen[groupIndex]?.add(optionIndex);
  }
  let extra = 0;
  const parts: string[] = [];
  const key: string[] = [];
  for (const [index, group] of groups.entries()) {
    const picked = [...(chosen[index] ?? [])].sort((a, b) => a - b);
    if (group.pick === "one" && picked.length > 1) return null;
    if (group.required && picked.length === 0) return null;
    const names: string[] = [];
    for (const optionIndex of picked) {
      const option = group.options[optionIndex];
      if (!option) return null;
      extra += option.price_paise;
      names.push(option.name);
      key.push(`${index}.${optionIndex}`);
    }
    if (names.length > 0) parts.push(`${group.name}: ${names.join(", ")}`);
  }
  return {
    extra,
    summary: fitText(parts.join(choiceGroupSeparator), maxChoicesLength),
    key: key.join(",")
  };
}

/** One line in a cart: a dish with the same picks always shares a line. */
export function cartLineKey(itemId: string, resolved: ResolvedChoices | null) {
  return resolved?.key ? `${itemId}~${resolved.key}` : itemId;
}

/**
 * Prices a cart from the menu as stored on the server, never from what the browser sends. Unknown or sold-out
 * dishes, and dishes whose choices no longer fit, are reported so the guest can be told. Lines with the same picks
 * are added together, never cut: `units` is the order's size, for the caller to check against maxOrderUnits.
 */
export function priceCart(cart: CartLine[], menu: PricedItem[], taxPercent: number) {
  const byId = new Map(menu.map((item) => [item.id, item]));
  const merged = new Map<string, PricedLine>();
  const unavailable: string[] = [];
  const changed: string[] = [];
  for (const line of cart.slice(0, maxLines)) {
    const quantity = Math.floor(Number(line.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    const item = byId.get(line.itemId);
    if (!item?.available) {
      if (!unavailable.includes(item?.name ?? "An item")) unavailable.push(item?.name ?? "An item");
      continue;
    }
    const resolved = resolveChoices(readChoices(item.choices), line.choices);
    if (!resolved) {
      if (!changed.includes(item.name)) changed.push(item.name);
      continue;
    }
    const key = cartLineKey(item.id, resolved);
    const before = merged.get(key);
    merged.set(key, {
      menu_item_id: item.id,
      name: item.name,
      veg: item.veg,
      unit_price_paise: item.price_paise + resolved.extra,
      quantity: (before?.quantity ?? 0) + quantity,
      choices: resolved.summary
    });
  }
  const lines = [...merged.values()];
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.unit_price_paise * line.quantity, 0);
  return { lines, unavailable, changed, units, subtotal, ...orderTotals(subtotal, taxPercent, 0) };
}

/** A discount comes off the items first, and tax is worked out on what is left, as GST is in India. */
export function orderTotals(subtotal: number, taxPercent: number, discountPercent: number) {
  const percent = Math.min(100, Math.max(0, discountPercent));
  const discount = Math.round((subtotal * percent) / 100);
  const tax = Math.round(((subtotal - discount) * Math.max(0, taxPercent)) / 100);
  return { discount, tax, total: subtotal - discount + tax };
}

export const orderStatuses = ["placed", "preparing", "ready", "served", "cancelled"] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const statusNames: Record<OrderStatus, string> = {
  placed: "New",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  cancelled: "Cancelled"
};

/** What the diner sees for each status. */
export const dinerStatus: Record<OrderStatus, string> = {
  placed: "Your order is with the kitchen",
  preparing: "The kitchen is preparing your order",
  ready: "Your order is ready",
  served: "Served. Enjoy your meal.",
  cancelled: "This order was cancelled. Please ask the staff."
};

/** The same for an order placed at a pickup point; the page names the pickup point beside it. */
export const pickupStatus: Record<OrderStatus, string> = {
  ...dinerStatus,
  ready: "Your order is ready. Please collect it.",
  served: "Collected. Enjoy!"
};

/** The same for a hotel room order, which staff bring to the room. */
export const roomStatus: Record<OrderStatus, string> = {
  ...dinerStatus,
  ready: "Your order is ready and on its way to your room.",
  served: "Delivered. Enjoy!"
};

/** What the guest reads for an order's status, by where it was placed. */
export function guestStatusText(status: OrderStatus, place: { pickup: boolean; room?: boolean }) {
  if (place.room) return roomStatus[status];
  return (place.pickup ? pickupStatus : dinerStatus)[status];
}

/** Order board column headings: the last column holds served table orders and collected pickup orders alike. */
export const columnNames: Record<OrderStatus, string> = { ...statusNames, served: "Served or collected" };

/** What staff call the last step: served at a table, collected from a pickup point, or delivered to a room. */
export function finishedName(pickup: boolean, room = false) {
  if (room) return "Delivered";
  return pickup ? "Collected" : statusNames.served;
}

/** The kitchen's next step for an order, or null when it's finished. */
export function nextStatus(status: OrderStatus): OrderStatus | null {
  const flow: OrderStatus[] = ["placed", "preparing", "ready", "served"];
  const index = flow.indexOf(status);
  return index >= 0 && index < flow.length - 1 ? (flow[index + 1] ?? null) : null;
}

/** Where an order goes: "Table 4", "Room 204", or a pickup point by its own name. */
export function placeName(label: string, pickup: boolean, room = false) {
  if (room) return `Room ${label}`;
  return pickup ? label : `Table ${label}`;
}

export function orderLabel(number: number) {
  return `#${String(number).padStart(3, "0")}`;
}

/** The Braille blank renders as nothing but isn't marked ignorable, so it is listed by hand. */
const blankFillers = new Set([0x2800]);
const hiddenCharacter = /[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
const keptJoiners = new Set([0x200c, 0x200d, 0xfe0f]);
const combiningMark = /\p{M}/u;
const visibleCharacter = /[\p{L}\p{N}\p{P}\p{S}]/u;
/** Enough for Indian scripts and emoji keycaps; more only stacks marks over the lines above and below. */
const maxMarksPerLetter = 3;

/**
 * Control characters, unpaired surrogates and invisible marks (text-direction overrides, zero-width spaces, soft
 * hyphens, tag characters, variation selectors, Hangul fillers) that can reverse, hide or blank out text on the
 * kitchen board. The joiners and emoji selector that Indian scripts and emoji need are kept.
 */
function isHiddenCharacter(character: string) {
  const code = character.codePointAt(0) ?? 0;
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || blankFillers.has(code)) return true;
  return hiddenCharacter.test(character) && !keptJoiners.has(code);
}

const graphemes =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;

/**
 * Trims text typed by a visitor and shortens it to `max` code points (what the database counts) without splitting
 * an emoji or a letter from its marks. Drops hidden characters, marks with no letter under them and marks stacked
 * past a few; text with nothing visible left becomes empty.
 */
export function cleanText(value: unknown, max: number) {
  const spaced = String(value ?? "").replace(/\s+/g, " ");
  const kept: string[] = [];
  let marks = 0;
  let hasBase = false;
  for (const character of spaced) {
    if (isHiddenCharacter(character)) continue;
    const code = character.codePointAt(0) ?? 0;
    if (combiningMark.test(character)) {
      if (!hasBase || marks >= maxMarksPerLetter) continue;
      marks += 1;
    } else if (!keptJoiners.has(code)) {
      marks = 0;
      hasBase = character !== " ";
    }
    kept.push(character);
  }
  const text = kept.join("").trim();
  if (!visibleCharacter.test(text)) return "";
  const pieces = graphemes ? Array.from(graphemes.segment(text), (piece) => piece.segment) : Array.from(text);
  let length = 0;
  let cut = "";
  for (const piece of pieces) {
    length += Array.from(piece).length;
    if (length > max) break;
    cut += piece;
  }
  return cut.trimEnd();
}

/**
 * A dish picture: a file shipped with the site under /menu, or an https link. Empty means no picture.
 * The database checks the same rule.
 */
export function parseImageUrl(value: unknown): { ok: true; value: string | null } | { ok: false } {
  const text = String(value ?? "").trim();
  if (!text) return { ok: true, value: null };
  const valid = text.length <= 500 && /^(\/menu\/[a-z0-9-]+\.(svg|png|jpg|jpeg|webp)|https:\/\/[^\s"'<>]+)$/.test(text);
  return valid ? { ok: true, value: text } : { ok: false };
}

export function isHexColor(value: string) {
  return /^#[0-9A-Fa-f]{6}$/.test(value);
}

/** Black or white text, whichever reads better on the restaurant's colour (WCAG relative luminance). */
export function textOn(hex: string) {
  if (!isHexColor(hex)) return "#ffffff";
  const channel = (index: number) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? "#ffffff" : "#111111";
}
