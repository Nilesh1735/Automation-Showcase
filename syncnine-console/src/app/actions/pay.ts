"use server";

import { refresh } from "next/cache";
import { isUtr } from "@/lib/billing";
import { supabaseSecretKey } from "@/lib/env";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { networkChecks, takeHits } from "@/lib/limiter";
import { logProblem } from "@/lib/problem";
import { requestIp } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

/**
 * "I've paid" on a client's pay page. Anyone with the link can call it, so the invoice's own key is checked in the
 * database and each network gets a few tries an hour. It only records the client's UPI reference: the payment counts
 * once someone on the team checks it in the UPI app and marks it paid.
 */
export async function claimPaidAction(_state: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "invoice", 36);
  const key = field(form, "key", 64);
  const utr = field(form, "utr", 30).replace(/[\s-]/g, "");
  if (!isUuid(id) || !/^[0-9a-f]{64}$/.test(key)) return failed("This payment link isn't valid.");
  if (!isUtr(utr)) return failed("Enter the 12-digit UPI reference from your UPI app's payment details.");
  const ip = await requestIp();
  if (!ip) return failed("Please try again in a minute.");
  const service = serviceClient();
  const pass = await takeHits(service, "pay", await networkChecks(supabaseSecretKey(), "pay", ip));
  if (!pass.ok) {
    return failed(
      pass.scope === "busy"
        ? "Please try again in a minute."
        : "Too many tries from this network. Please try again later."
    );
  }
  const { data, error } = await service.rpc("claim_invoice_paid", { p_invoice: id, p_key: key, p_utr: utr });
  if (error) {
    logProblem("a payment claim failed", { code: error.code });
    return failed("That didn't go through. Please try again.");
  }
  if (data === null) return failed("This payment link isn't valid.");
  refresh();
  if (data === "paid") return done("This payment is already confirmed. Thank you.");
  if (data === "cancelled") return failed("This payment link was cancelled.");
  return done("Thanks. We'll check the payment and confirm it shortly.");
}
