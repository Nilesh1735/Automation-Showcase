"use server";

import { z } from "zod";
import { markUpiSent } from "@/lib/diner";
import { limitMessage } from "@/lib/messages";
import { takeVisitorHit } from "@/lib/ratelimit";

const tokenSchema = z.object({ orderId: z.uuid(), token: z.string().regex(/^[0-9a-f]{32}$/) });

/** The guest's "I've paid" after paying by UPI. Checked against the order's access key on the server. */
export async function markUpiSentAction(orderId: string, token: string) {
  const input = tokenSchema.safeParse({ orderId, token });
  if (!input.success)
    return { ok: false as const, error: "Something in the request wasn't valid. Please reload the page." };
  const pass = await takeVisitorHit("payment");
  if (!pass.ok) return { ok: false as const, error: limitMessage("payment", pass.scope, pass.retryAfterSeconds) };
  return markUpiSent(input.data.orderId, input.data.token);
}
