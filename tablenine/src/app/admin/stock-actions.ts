"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cleanText, parseRupees } from "@/lib/core";
import { staffMessage } from "@/lib/db-message";
import { canManage } from "@/lib/roles";
import { staffWithRole } from "@/lib/staff";
import { stockUnits } from "@/lib/stock";
import { serviceClient } from "@/lib/supabase/server";

// Inventory: stock items, purchases, wastage, counts and recipes. Owners and managers only; everyone on staff can
// read stock levels. Changes to stock go through record_stock and set_recipe, which keep the log and the levels in
// step (supabase/migrations/20261219000014_inventory.sql).

export type StockResult<T = null> = { error: string; value?: T };

const failed = (error = "That didn't save. Please try again."): StockResult<never> => ({ error });
const notAllowed = "Only a manager can change stock.";

/** "2", "0.5" or "1.250": up to 9 digits and 3 decimals, as the stock tables store. Null when it isn't a number. */
function parseAmount(value: unknown) {
  const text = String(value ?? "").replace(/[,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(text)) return null;
  const amount = Number(text);
  return Number.isFinite(amount) ? amount : null;
}

const itemSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().max(200),
  unit: z.enum(stockUnits),
  reorderLevel: z.string().max(20),
  markSoldOut: z.boolean(),
  active: z.boolean()
});

/** Adds a stock item, or changes one's name, unit, low-stock level or sold-out setting. */
export async function saveStockItemAction(payload: unknown): Promise<StockResult<{ id: string }>> {
  const staff = await staffWithRole(canManage);
  if (!staff) return failed(notAllowed);
  const input = itemSchema.safeParse(payload);
  if (!input.success) return failed("Check the stock item's details.");
  const name = cleanText(input.data.name, 60);
  if (!name) return failed("Give the stock item a name.");
  const reorder = input.data.reorderLevel.trim() ? parseAmount(input.data.reorderLevel) : 0;
  if (reorder === null) return failed("Enter the low-stock level as a number, like 2 or 0.5.");
  const values = {
    name,
    unit: input.data.unit,
    reorder_level: reorder,
    mark_sold_out: input.data.markSoldOut,
    active: input.data.active,
    updated_at: new Date().toISOString()
  };
  const db = serviceClient();
  const { data, error } = input.data.id
    ? await db.from("stock_items").update(values).eq("id", input.data.id).select("id").maybeSingle()
    : await db.from("stock_items").insert(values).select("id").single();
  if (error?.code === "23505") return failed("There's already a stock item with that name.");
  if (error || !data) return failed();
  // Switching "sold out when it runs out" on, or the item off, takes effect for dishes now, not at the next order.
  await db.rpc("stock_sync_menu", { p_item: data.id });
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/menu");
  return { error: "", value: { id: data.id } };
}

const recordSchema = z.object({
  itemId: z.uuid(),
  reason: z.enum(["purchase", "waste", "count"]),
  amount: z.string().max(20),
  cost: z.string().max(20),
  note: z.string().max(400)
});

/** A purchase (adds), wastage (takes away) or a count (sets stock to what was counted). Returns the new level. */
export async function recordStockAction(payload: unknown): Promise<StockResult<{ onHand: number }>> {
  const staff = await staffWithRole(canManage);
  if (!staff) return failed(notAllowed);
  const input = recordSchema.safeParse(payload);
  if (!input.success) return failed("Check the amount.");
  const amount = parseAmount(input.data.amount);
  if (amount === null) return failed("Enter the amount as a number, like 2 or 0.5.");
  const costText = input.data.cost.trim();
  const cost = input.data.reason === "purchase" && costText ? parseRupees(costText) : null;
  if (input.data.reason === "purchase" && costText && cost === null)
    return failed("Enter the cost in rupees, like 450 or 450.50.");
  const { data, error } = await serviceClient().rpc("record_stock", {
    p_item: input.data.itemId,
    p_reason: input.data.reason,
    p_amount: amount,
    p_cost: cost,
    p_note: cleanText(input.data.note, 200),
    p_by: staff.userId
  });
  if (error) return failed(staffMessage(error));
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/menu");
  return { error: "", value: { onHand: Number(data) } };
}

const recipeSchema = z.object({
  menuItemId: z.uuid(),
  lines: z.array(z.object({ stockItemId: z.uuid(), quantity: z.string().max(20) })).max(20)
});

/** Replaces a dish's recipe: how much of each stock item one portion uses. An empty list removes it. */
export async function saveRecipeAction(menuItemId: string, lines: unknown): Promise<StockResult> {
  const staff = await staffWithRole(canManage);
  if (!staff) return failed(notAllowed);
  const input = recipeSchema.safeParse({ menuItemId, lines });
  if (!input.success) return failed("Check the recipe. A dish can use up to 20 stock items.");
  const seen = new Set<string>();
  const rows: { stock_item_id: string; quantity: number }[] = [];
  for (const line of input.data.lines) {
    const quantity = parseAmount(line.quantity);
    if (quantity === null || quantity <= 0 || quantity > 100_000)
      return failed("Enter how much each portion uses, more than 0, like 0.2 or 1.");
    if (seen.has(line.stockItemId)) return failed("Each stock item can be in a recipe only once.");
    seen.add(line.stockItemId);
    rows.push({ stock_item_id: line.stockItemId, quantity });
  }
  const { error } = await serviceClient().rpc("set_recipe", { p_menu_item: input.data.menuItemId, p_lines: rows });
  if (error?.code === "23503") return failed("One of those stock items no longer exists.");
  if (error) return failed(staffMessage(error));
  revalidatePath("/admin/menu");
  revalidatePath("/admin/inventory");
  return { error: "", value: null };
}
