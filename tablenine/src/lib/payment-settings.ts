import { z } from "zod";
import { isGstin, isUpiId } from "@/lib/payments";

const upiSchema = z
  .object({
    pay_upi: z.boolean(),
    upi_id: z
      .string()
      .trim()
      .max(100, "Check the UPI ID. It looks like name@bank.")
      .refine((value) => value === "" || isUpiId(value), "Check the UPI ID. It looks like name@bank."),
    upi_name: z.string().trim().max(60, "Keep the payee name to 60 characters."),
    gstin: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase().replace(/\s/g, ""))
      .refine((value) => value === "" || isGstin(value), "Check the GSTIN. It has 15 letters and digits.")
  })
  .refine((value) => !value.pay_upi || value.upi_id !== "", {
    message: "Add your UPI ID to let guests pay by UPI."
  });

/** The UPI and GSTIN settings a manager typed, checked and ready to save, or the first problem in words. */
export function parseUpiSettings(input: {
  pay_upi: boolean;
  upi_id: string;
  upi_name: string;
  gstin: string;
}):
  | { ok: true; value: { pay_upi: boolean; upi_id: string | null; upi_name: string; gstin: string | null } }
  | { ok: false; error: string } {
  const parsed = upiSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the UPI settings." };
  const { pay_upi, upi_id, upi_name, gstin } = parsed.data;
  return { ok: true, value: { pay_upi, upi_id: upi_id || null, upi_name, gstin: gstin || null } };
}

/** At least one way to pay must stay on. UPI counts only with a UPI ID. */
export function hasAWayToPay(values: { pay_at_counter: boolean; pay_online: boolean; pay_upi: boolean }) {
  return values.pay_at_counter || values.pay_online || values.pay_upi;
}
