"use server";

import { z } from "zod";
import { leaveFeedback, markUpiSent, maxFeedbackComment } from "@/lib/diner";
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

/** The guest's stars and comment once the order is served. One per order, checked on the server. */
export async function leaveFeedbackAction(orderId: string, token: string, rating: number, comment: string) {
  const input = tokenSchema
    .extend({ rating: z.number().int().min(1).max(5), comment: z.string().max(maxFeedbackComment * 2) })
    .safeParse({ orderId, token, rating, comment });
  if (!input.success)
    return { ok: false as const, error: "Something in the request wasn't valid. Please reload the page." };
  const pass = await takeVisitorHit("payment");
  if (!pass.ok) return { ok: false as const, error: limitMessage("payment", pass.scope, pass.retryAfterSeconds) };
  return leaveFeedback(input.data.orderId, input.data.token, input.data.rating, input.data.comment);
}
