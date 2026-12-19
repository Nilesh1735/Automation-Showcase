"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  cleanText,
  maxChoiceGroups,
  maxChoiceOptions,
  maxLineQuantity,
  maxLines,
  orderTotals,
  parseRupees,
  priceCart
} from "@/lib/core";
import { getMenu, getSettings } from "@/lib/data";
import { staffMessage } from "@/lib/db-message";
import { deskPaidVias } from "@/lib/payments";
import { canFrontDesk, canManage } from "@/lib/roles";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

// Billing at the counter and front desk: staff take orders themselves, settle several orders on one bill, and fix or
// void bills. Every action checks the signed-in staff member's role first; the database functions it then calls with
// the secret key check the orders themselves (supabase/migrations/20261219000013_rooms_and_billing.sql).

export type ActionResult<T = null> = { error: string; value?: T };

const failed = (error = "That didn't save. Please try again."): ActionResult<never> => ({ error });
const notAllowed = "Your role can't do that. Please ask a manager.";

/** A staff order can be bigger than a guest's: a party or a takeaway for an office. */
const maxStaffUnits = 200;
const maxCustomLines = 10;

const staffOrderSchema = z.object({
  place: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("place"), tableId: z.uuid() }),
    z.object({ kind: z.literal("walk-in"), label: z.string().max(60) })
  ]),
  cart: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.number().int().min(1).max(maxLineQuantity),
        choices: z
          .array(z.object({ group: z.string().max(60), option: z.string().max(60) }))
          .max(maxChoiceGroups * maxChoiceOptions)
          .optional()
      })
    )
    .max(maxLines),
  /** Lines with a price typed by a manager, such as laundry on a room bill. */
  custom: z
    .array(
      z.object({
        name: z.string().max(120),
        price: z.string().max(20),
        quantity: z.number().int().min(1).max(maxLineQuantity)
      })
    )
    .max(maxCustomLines),
  guestName: z.string().max(120),
  note: z.string().max(400),
  /** "room" adds the order to the room's open stay; "counter" is paid when settled. */
  payment: z.enum(["counter", "room"])
});

export type StaffOrderInput = z.infer<typeof staffOrderSchema>;

/**
 * An order taken by staff: priced from the menu on the server like a guest's, sent to the kitchen board, and left
 * unpaid until it is settled (or, for a room, until checkout).
 */
export async function createStaffOrderAction(
  payload: unknown
): Promise<ActionResult<{ orderId: string; number: number }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  const parsed = staffOrderSchema.safeParse(payload);
  if (!parsed.success) return failed("Something in the order wasn't valid. Please check it.");
  const input = parsed.data;
  if (input.custom.length > 0 && !canManage(staff.role))
    return failed("Only a manager can add a line with its own price.");
  if (input.cart.length === 0 && input.custom.length === 0) return failed("Add something to the order first.");

  const custom: { name: string; price: number; quantity: number }[] = [];
  for (const line of input.custom) {
    const name = cleanText(line.name, 80);
    const price = parseRupees(line.price);
    if (!name || price === null) return failed("Give each extra line a name and a price.");
    custom.push({ name, price, quantity: line.quantity });
  }

  const db = serviceClient();
  let table: { id: string; label: string; pickup: boolean; room: boolean } | null = null;
  if (input.place.kind === "place") {
    const { data } = await db
      .from("dining_tables")
      .select("id, label, pickup, room, active")
      .eq("id", input.place.tableId)
      .maybeSingle();
    if (!data?.active) return failed("That table, counter or room isn't active.");
    table = data;
  }
  const label = table
    ? table.label
    : cleanText(input.place.kind === "walk-in" ? input.place.label : "", 30) || "Takeaway";

  let stayId: string | null = null;
  if (input.payment === "room") {
    if (!table?.room) return failed("Only a room's orders can go on a room bill.");
    const { data: stay } = await db
      .from("stays")
      .select("id")
      .eq("table_id", table.id)
      .is("closed_at", null)
      .maybeSingle();
    if (!stay) return failed("This room isn't checked in. Check the guest in first, or take payment now.");
    stayId = stay.id;
  }

  const loaded = await Promise.all([getSettings(), getMenu()]).catch(() => null);
  if (!loaded) return failed("We couldn't load the menu. Please try again.");
  const [settings, menu] = loaded;
  const priced = priceCart(input.cart, menu.items, settings.tax_percent);
  if (priced.unavailable.length > 0) return failed(`${priced.unavailable.join(", ")} is sold out.`);
  if (priced.changed.length > 0)
    return failed(`The choices for ${priced.changed.join(", ")} have changed. Add it again.`);

  if (priced.lines.some((line) => line.quantity > maxLineQuantity))
    return failed(`Up to ${maxLineQuantity} of one dish fit on an order. Take the rest as a second order.`);
  const lines = [
    ...priced.lines,
    ...custom.map((line) => ({
      menu_item_id: null,
      name: line.name,
      veg: true,
      unit_price_paise: line.price,
      quantity: line.quantity,
      choices: ""
    }))
  ];
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (units > maxStaffUnits) return failed(`An order can have up to ${maxStaffUnits} items.`);
  const subtotal = lines.reduce((sum, line) => sum + line.unit_price_paise * line.quantity, 0);
  if (subtotal > 10_000_000_00) return failed("That order is too large.");
  const totals = orderTotals(subtotal, settings.tax_percent, 0);

  const { data: order, error } = await db
    .from("orders")
    .insert({
      table_id: table?.id ?? null,
      table_label: label,
      pickup: table ? table.pickup : true,
      stay_id: stayId,
      source: "staff",
      created_by: staff.userId,
      tax_percent: settings.tax_percent,
      guest_name: cleanText(input.guestName, 60),
      note: cleanText(input.note, 200),
      payment_method: input.payment,
      payment_status: "unpaid",
      subtotal_paise: subtotal,
      discount_paise: totals.discount,
      tax_paise: totals.tax,
      total_paise: totals.total
    })
    .select("id, number")
    .single();
  if (error || !order) return failed(staffMessage(error, "We couldn't save the order. Please try again."));

  const { error: itemsError } = await db
    .from("order_items")
    .insert(lines.map((line) => ({ ...line, order_id: order.id })));
  const { error: accessError } = itemsError
    ? { error: itemsError }
    : await db.from("order_access").insert({ order_id: order.id });
  if (itemsError || accessError) {
    await db.from("orders").delete().eq("id", order.id);
    return failed("We couldn't save the order. Please try again.");
  }
  revalidatePath("/admin/billing");
  return { error: "", value: { orderId: order.id, number: order.number } };
}

const settleSchema = z.object({
  orderIds: z.array(z.uuid()).min(1).max(50),
  paidVia: z.enum(deskPaidVias),
  discount: z.string().max(20)
});

/**
 * Settles unpaid orders from one place on one bill. A discount, in rupees before tax, is for owners and managers.
 * Returns the new bill's id.
 */
export async function settleOrdersAction(
  orderIds: string[],
  paidVia: string,
  discount = ""
): Promise<ActionResult<{ invoiceId: string }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  const input = settleSchema.safeParse({ orderIds, paidVia, discount });
  if (!input.success) return failed("Choose the orders and how they were paid.");
  const discountText = input.data.discount.trim();
  const discountPaise = discountText ? parseRupees(discountText) : 0;
  if (discountPaise === null) return failed("Enter the discount in rupees, like 50 or 49.50.");
  if (discountPaise > 0 && !canManage(staff.role)) return failed("Only a manager can give a discount.");

  const { data, error } = await serviceClient().rpc("settle_orders", {
    p_ids: [...new Set(input.data.orderIds)],
    p_paid_via: input.data.paidVia,
    p_discount: discountPaise,
    p_by: staff.userId
  });
  if (error || typeof data !== "string")
    return failed(staffMessage(error, "We couldn't settle the bill. Please try again."));
  revalidatePath("/admin/billing");
  revalidatePath("/admin/orders");
  return { error: "", value: { invoiceId: data } };
}

/** Voids a bill made in error. Owners and managers only; the number stays used and the orders stay paid. */
export async function voidInvoiceAction(invoiceId: string, reason: string): Promise<ActionResult> {
  const staff = await staffWithRole(canManage);
  if (!staff) return failed("Only a manager can void a bill.");
  const input = z.object({ invoiceId: z.uuid(), reason: z.string().max(400) }).safeParse({ invoiceId, reason });
  if (!input.success) return failed();
  const why = cleanText(input.data.reason, 200);
  if (!why) return failed("Say why the bill is voided.");
  const { error } = await serviceClient().rpc("void_invoice", {
    p_invoice: input.data.invoiceId,
    p_reason: why,
    p_by: staff.userId
  });
  if (error) return failed(staffMessage(error));
  revalidatePath("/admin/billing");
  return { error: "" };
}

/** Corrects how a bill was paid (cash, card or UPI). Owners and managers only; online payments can't be changed. */
export async function setInvoicePaidViaAction(invoiceId: string, paidVia: string): Promise<ActionResult> {
  const staff = await staffWithRole(canManage);
  if (!staff) return failed("Only a manager can change how a bill was paid.");
  const input = z.object({ invoiceId: z.uuid(), paidVia: z.enum(deskPaidVias) }).safeParse({ invoiceId, paidVia });
  if (!input.success) return failed();
  const { error } = await serviceClient().rpc("set_invoice_paid_via", {
    p_invoice: input.data.invoiceId,
    p_paid_via: input.data.paidVia,
    p_by: staff.userId
  });
  if (error) return failed(staffMessage(error));
  revalidatePath("/admin/billing");
  return { error: "" };
}
