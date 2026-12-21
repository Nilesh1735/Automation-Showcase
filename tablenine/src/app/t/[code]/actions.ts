"use server";

import { z } from "zod";
import { maxChoiceGroups, maxChoiceOptions, maxLineQuantity, maxLines } from "@/lib/core";
import { confirmPayment, placeOrder, requestCode, switchToCounter, verifyCode } from "@/lib/diner";
import { limitMessage } from "@/lib/messages";
import { takeVisitorHit } from "@/lib/ratelimit";
import { verifyRoomPin } from "@/lib/stays";

// Server actions are public endpoints: every input is checked here before it reaches lib/diner.ts.

const short = (max: number) => z.string().max(max);
const invalid = { ok: false as const, error: "Something in the request wasn't valid. Please reload the page." };
/** A Turnstile token, when Turnstile is on (src/lib/turnstile.ts). */
const turnstile = short(2048).optional();

export async function requestCodeAction(tableCode: string, phone: string, turnstileToken?: string) {
  const input = z
    .object({ tableCode: short(64), phone: short(20), turnstileToken: turnstile })
    .safeParse({ tableCode, phone, turnstileToken });
  return input.success ? requestCode(input.data.tableCode, input.data.phone, input.data.turnstileToken) : invalid;
}

export async function verifyCodeAction(phone: string, code: string) {
  const input = z.object({ phone: short(20), code: short(10) }).safeParse({ phone, code });
  return input.success ? verifyCode(input.data.phone, input.data.code) : invalid;
}

/** Hotel rooms: the guest types the PIN the front desk gave them, once, to use the room bill. */
export async function verifyRoomPinAction(tableCode: string, pin: string) {
  const input = z.object({ tableCode: short(64), pin: short(8) }).safeParse({ tableCode, pin });
  return input.success ? verifyRoomPin(input.data.tableCode, input.data.pin) : invalid;
}

/** The phone's position: degrees, and how far off it may be in metres. */
const spotSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(1_000_000)
});

const orderSchema = z.object({
  tableCode: short(64),
  cart: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.number().int().min(1).max(maxLineQuantity),
        choices: z
          .array(z.object({ group: short(60), option: short(60) }))
          .max(maxChoiceGroups * maxChoiceOptions)
          .optional()
      })
    )
    .min(1)
    .max(maxLines),
  note: short(400),
  payment: z.enum(["counter", "online", "upi", "room"]),
  guest: z.object({ name: short(80), phone: short(20), proof: short(200), optIn: z.boolean() }).nullable(),
  stayProof: short(200).nullable().optional(),
  location: spotSchema.nullable().optional(),
  turnstileToken: turnstile
});

export async function placeOrderAction(payload: unknown) {
  const input = orderSchema.safeParse(payload);
  if (!input.success) return invalid;
  const { turnstileToken, ...order } = input.data;
  return placeOrder(order, turnstileToken);
}

const tokenSchema = z.object({ orderId: z.uuid(), token: z.string().regex(/^[0-9a-f]{32}$/) });

/** Payment steps need the order's token, but each still costs queries, so they are counted per visitor too. */
async function paymentLimit() {
  const pass = await takeVisitorHit("payment");
  return pass.ok ? null : { ok: false as const, error: limitMessage("payment", pass.scope, pass.retryAfterSeconds) };
}

export async function confirmPaymentAction(orderId: string, token: string, paymentId: string, signature: string) {
  const input = tokenSchema
    .extend({ paymentId: short(64), signature: short(128) })
    .safeParse({ orderId, token, paymentId, signature });
  if (!input.success) return invalid;
  return (
    (await paymentLimit()) ??
    confirmPayment(input.data.orderId, input.data.token, input.data.paymentId, input.data.signature)
  );
}

export async function switchToCounterAction(orderId: string, token: string, location?: unknown) {
  const input = tokenSchema
    .extend({ location: spotSchema.nullable().optional() })
    .safeParse({ orderId, token, location });
  if (!input.success) return invalid;
  return (await paymentLimit()) ?? switchToCounter(input.data.orderId, input.data.token, input.data.location);
}
