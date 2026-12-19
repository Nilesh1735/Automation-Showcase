"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cleanText, parseRupees } from "@/lib/core";
import { staffMessage } from "@/lib/db-message";
import { deskPaidVias } from "@/lib/payments";
import { canFrontDesk, canManage } from "@/lib/roles";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

// The front desk: check a hotel guest in (which makes their room PIN), show or change the PIN, and check out, which
// settles the room bill. Owners, managers and front desk staff only. The PIN is never stored where staff sign-ins
// can read it directly; these actions fetch it with the secret key after checking the role.

export type RoomResult<T = null> = { error: string; value?: T };

const failed = (error = "That didn't save. Please try again."): RoomResult<never> => ({ error });
const notAllowed = "Only the front desk or a manager can do that.";

/** Digits with an optional leading +, 7 to 15 of them, as the stays table accepts; empty is fine. */
function cleanPhone(value: unknown) {
  const text = String(value ?? "").replace(/[\s()-]/g, "");
  if (!text) return "";
  return /^\+?[0-9]{7,15}$/.test(text) ? text : null;
}

export async function checkInAction(
  tableId: string,
  guestName: string,
  guestPhone: string
): Promise<RoomResult<{ stayId: string; pin: string }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  if (!z.uuid().safeParse(tableId).success) return failed("Choose a room.");
  const name = cleanText(String(guestName ?? "").slice(0, 200), 60);
  if (!name) return failed("Enter the guest's name.");
  const phone = cleanPhone(String(guestPhone ?? "").slice(0, 40));
  if (phone === null) return failed("Enter the phone number with digits only, or leave it empty.");
  const { data, error } = await serviceClient().rpc("open_stay", {
    p_table: tableId,
    p_guest: name,
    p_phone: phone,
    p_by: staff.userId
  });
  const row = Array.isArray(data) ? (data[0] as { stay_id?: string; pin?: string } | undefined) : undefined;
  if (error?.code === "23505") return failed("This room is already checked in.");
  if (error || !row?.stay_id || !row.pin) return failed(staffMessage(error, "We couldn't check the guest in."));
  revalidatePath("/admin/rooms");
  return { error: "", value: { stayId: row.stay_id, pin: row.pin } };
}

/** The current PIN of an open stay, and whether wrong tries have locked it. */
export async function showPinAction(stayId: string): Promise<RoomResult<{ pin: string; locked: boolean }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  if (!z.uuid().safeParse(stayId).success) return failed();
  const db = serviceClient();
  const { data: stay } = await db.from("stays").select("id").eq("id", stayId).is("closed_at", null).maybeSingle();
  if (!stay) return failed("This guest has checked out.");
  const { data } = await db.from("stay_pins").select("pin, wrong_tries").eq("stay_id", stayId).maybeSingle();
  if (!data) return failed("This stay has no PIN. Make a new one.");
  return { error: "", value: { pin: data.pin, locked: data.wrong_tries >= 5 } };
}

/** A new PIN for an open stay; the old one stops working at once. */
export async function newPinAction(stayId: string): Promise<RoomResult<{ pin: string }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  if (!z.uuid().safeParse(stayId).success) return failed();
  const { data, error } = await serviceClient().rpc("reset_stay_pin", { p_stay: stayId });
  if (error || typeof data !== "string") return failed(staffMessage(error, "We couldn't make a new PIN."));
  return { error: "", value: { pin: data } };
}

/**
 * Checkout: settles the stay's room orders on one bill, paid by cash, card or UPI, and closes the stay. A discount, in
 * rupees before tax, is for owners and managers. Returns the bill's id, or null when there was nothing to pay.
 */
export async function checkOutAction(
  stayId: string,
  paidVia: string,
  discount = ""
): Promise<RoomResult<{ invoiceId: string | null }>> {
  const staff = await staffWithRole(canFrontDesk);
  if (!staff) return failed(notAllowed);
  const input = z
    .object({ stayId: z.uuid(), paidVia: z.enum(deskPaidVias), discount: z.string().max(20) })
    .safeParse({ stayId, paidVia, discount });
  if (!input.success) return failed("Choose how the guest paid.");
  const discountText = input.data.discount.trim();
  const discountPaise = discountText ? parseRupees(discountText) : 0;
  if (discountPaise === null) return failed("Enter the discount in rupees, like 50 or 49.50.");
  if (discountPaise > 0 && !canManage(staff.role)) return failed("Only a manager can give a discount.");
  const { data, error } = await serviceClient().rpc("close_stay", {
    p_stay: input.data.stayId,
    p_paid_via: input.data.paidVia,
    p_discount: discountPaise,
    p_by: staff.userId
  });
  if (error) return failed(staffMessage(error, "We couldn't check the guest out. Please try again."));
  revalidatePath("/admin/rooms");
  revalidatePath("/admin/billing");
  return { error: "", value: { invoiceId: typeof data === "string" ? data : null } };
}
