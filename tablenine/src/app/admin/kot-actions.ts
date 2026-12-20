"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const orderId = z.uuid();

/**
 * Records a kitchen ticket before it prints and returns its copy number (1 for the first). For an automatic print,
 * 0 means another device has printed it already, or the order is cancelled, so this one prints nothing.
 */
export async function recordKotAction(id: string, auto: boolean): Promise<{ copy: number; error: string }> {
  const staff = await requireStaff();
  const parsed = orderId.safeParse(id);
  if (!parsed.success) return { copy: 0, error: "We couldn't find that order." };
  const { data, error } = await serviceClient().rpc("record_kot", {
    p_order: parsed.data,
    p_auto: auto === true,
    p_staff: staff.userId
  });
  if (error) return { copy: 0, error: "The ticket wasn't saved in the print log." };
  return { copy: typeof data === "number" ? data : Number(data) || 0, error: "" };
}
