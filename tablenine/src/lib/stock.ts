/** Stock units and how they read, shared by the inventory screens and the server. The stock tables accept these. */
export const stockUnits = ["kg", "g", "l", "ml", "pcs"] as const;
export type StockUnit = (typeof stockUnits)[number];

export const unitNames: Record<StockUnit, string> = {
  kg: "kg",
  g: "grams",
  l: "litres",
  ml: "ml",
  pcs: "pieces"
};

/** A stock amount for people: up to 3 decimals, without trailing zeros, "1.5 kg". */
export function stockAmount(value: number | string, unit: StockUnit) {
  const number = Number(value);
  const text = Number.isFinite(number) ? String(Math.round(number * 1000) / 1000) : "0";
  return `${text} ${unit}`;
}

/** Whether an item is at or below its low-stock level (a level of 0 means "only when it runs out"). */
export function isLowStock(item: { on_hand: number | string; reorder_level: number | string }) {
  return Number(item.on_hand) <= Number(item.reorder_level);
}
