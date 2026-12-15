"use server";

import { z } from "zod";
import { confirmPayment, placeOrder, requestCode, switchToCounter, verifyCode } from "@/lib/diner";

// Server actions are public endpoints: every input is checked here before it reaches lib/diner.ts.

const short = (max: number) => z.string().max(max);
const invalid = { ok: false as const, error: "Something in the request wasn't valid. Please reload the page." };

export async function requestCodeAction(tableCode: string, phone: string) {
  const input = z.object({ tableCode: short(64), phone: short(20) }).safeParse({ tableCode, phone });
  return input.success ? requestCode(input.data.tableCode, input.data.phone) : invalid;
}

export async function verifyCodeAction(phone: string, code: string) {
  const input = z.object({ phone: short(20), code: short(10) }).safeParse({ phone, code });
  return input.success ? verifyCode(input.data.phone, input.data.code) : invalid;
}

const orderSchema = z.object({
  tableCode: short(64),
  cart: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.number().int().min(1).max(50),
        choices: z
          .array(z.object({ group: short(60), option: short(60) }))
          .max(80)
          .optional()
      })
    )
    .min(1)
    .max(40),
  note: short(400),
  payment: z.enum(["counter", "online"]),
  guest: z.object({ name: short(80), phone: short(20), proof: short(200), optIn: z.boolean() }).nullable()
});

export async function placeOrderAction(payload: unknown) {
  const input = orderSchema.safeParse(payload);
  return input.success ? placeOrder(input.data) : invalid;
}

const tokenSchema = z.object({ orderId: z.uuid(), token: z.string().regex(/^[0-9a-f]{32}$/) });

export async function confirmPaymentAction(orderId: string, token: string, paymentId: string, signature: string) {
  const input = tokenSchema
    .extend({ paymentId: short(64), signature: short(128) })
    .safeParse({ orderId, token, paymentId, signature });
  return input.success
    ? confirmPayment(input.data.orderId, input.data.token, input.data.paymentId, input.data.signature)
    : invalid;
}

export async function switchToCounterAction(orderId: string, token: string) {
  const input = tokenSchema.safeParse({ orderId, token });
  return input.success ? switchToCounter(input.data.orderId, input.data.token) : invalid;
}
