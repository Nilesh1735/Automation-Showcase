import "server-only";
import { hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { getSettings, getTableByCode } from "@/lib/data";
import { hasOtpSecret, otpSecret } from "@/lib/env";
import { waitText } from "@/lib/messages";
import { takeVisitorHit } from "@/lib/ratelimit";
import { serviceClient } from "@/lib/supabase/server";

/**
 * Hotel guests on the room bill. The front desk checks a guest in and gives them a 4-digit PIN; the guest types it once
 * and gets a signed proof, kept in their browser, that lets them add orders to that stay until checkout. The proof
 * names the stay and the PIN's generation, so it stops working the moment the guest checks out or the front desk makes
 * a new PIN, even before it expires.
 */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const tableCodeShape = /^[0-9a-f]{24}$/;
const pinShape = /^[0-9]{4}$/;
const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const proofShape = /^(\d{13})\.([0-9a-f-]{36})\.([1-9]\d{0,8})\.([0-9a-f]{64})$/;
const proofLifetimeMs = 24 * 60 * 60 * 1000;
/** One answer for a wrong PIN, a locked PIN and a room nobody is staying in, so the QR alone tells nothing. */
const wrongPin = "That PIN didn't work. Check it, or ask the front desk for a new PIN.";

/** Whether rooms can use the room bill at all: the proof is signed with OTP_SECRET. */
export function roomBillAvailable() {
  return hasOtpSecret();
}

export type StayProof = { stayId: string; generation: number };

async function signature(stayId: string, tableId: string, generation: number, expiresAt: number) {
  return hmacSha256Hex(otpSecret(), `stay|${stayId}|${tableId}|${generation}|${expiresAt}`);
}

/**
 * Checks a guest's PIN for the room behind a QR code. Each guess is counted per browser and network (as code tries
 * are), and the database locks the PIN after 5 wrong guesses in total, so a new PIN from the desk works at once. A wrong PIN, a
 * locked PIN and a room that isn't checked in get the same answer, so the QR code never tells anyone whether a room is
 * taken; staff see a lock on the Rooms page.
 */
/** Wrong answers all take at least this long, so timing doesn't tell a free room from a taken one. */
const wrongAnswerMs = 250;

async function evenTiming(started: number) {
  const wait = wrongAnswerMs - (Date.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

export async function verifyRoomPin(tableCode: string, pin: string): Promise<Result<{ proof: string }>> {
  if (!tableCodeShape.test(tableCode))
    return { ok: false, error: "This QR code isn't active. Please call the front desk." };
  if (!pinShape.test(pin)) return { ok: false, error: "Enter the 4-digit PIN from the front desk." };
  if (!roomBillAvailable()) return { ok: false, error: "The room bill isn't set up yet. Please pay now." };
  const table = await getTableByCode(tableCode);
  if (!table?.room) return { ok: false, error: "This QR code isn't active. Please call the front desk." };
  const settings = await getSettings().catch(() => null);
  if (!settings?.pay_at_checkout) return { ok: false, error: "Paying at checkout is off. Please pay now." };

  const pass = await takeVisitorHit("verify");
  if (!pass.ok) {
    return {
      ok: false,
      error:
        pass.scope === "busy"
          ? `We can't check PINs just now. Please try again ${waitText(pass.retryAfterSeconds)}, or pay now.`
          : `Too many PIN tries. Please try again ${waitText(pass.retryAfterSeconds)}, or ask the front desk.`
    };
  }

  const started = Date.now();
  const { data, error } = await serviceClient().rpc("check_stay_pin", { p_table: table.id, p_guess: pin });
  const row = Array.isArray(data)
    ? (data[0] as { result?: string; stay_id?: string | null; generation?: number | null } | undefined)
    : undefined;
  if (error || !row?.result) {
    await pass.release();
    return { ok: false, error: "We couldn't check the PIN. Please try again." };
  }
  const generation = row.generation;
  if (
    row.result !== "ok" ||
    !row.stay_id ||
    !uuidShape.test(row.stay_id) ||
    typeof generation !== "number" ||
    !Number.isInteger(generation) ||
    generation < 1
  ) {
    await evenTiming(started);
    return { ok: false, error: wrongPin };
  }

  await pass.release();
  const expiresAt = Date.now() + proofLifetimeMs;
  const signed = await signature(row.stay_id, table.id, generation, expiresAt);
  return { ok: true, value: { proof: `${expiresAt}.${row.stay_id}.${generation}.${signed}` } };
}

/** The stay and PIN generation a proof was signed for, if it matches this room and hasn't expired. No queries. */
export async function stayFromProof(proof: unknown, tableId: string): Promise<StayProof | null> {
  if (typeof proof !== "string" || !roomBillAvailable()) return null;
  const match = proofShape.exec(proof);
  if (!match) return null;
  const [, expires, stayId, gen, signed] = match;
  const expiresAt = Number(expires);
  const generation = Number(gen);
  if (!stayId || !signed || !uuidShape.test(stayId) || !Number.isFinite(expiresAt) || expiresAt < Date.now())
    return null;
  if (!Number.isSafeInteger(generation) || generation < 1) return null;
  return safeEqual(signed, await signature(stayId, tableId, generation, expiresAt)) ? { stayId, generation } : null;
}

/** Whether a proof's stay is still open in this room and its PIN hasn't been replaced since. */
export async function stayIsOpen(stay: StayProof, tableId: string) {
  const { data, error } = await serviceClient()
    .from("stays")
    .select("id, stay_pins(generation)")
    .eq("id", stay.stayId)
    .eq("table_id", tableId)
    .is("closed_at", null)
    .maybeSingle();
  if (error || !data) return false;
  const pins = (data as { stay_pins?: unknown }).stay_pins;
  const pin = (Array.isArray(pins) ? pins[0] : pins) as { generation?: unknown } | null | undefined;
  return pin?.generation === stay.generation;
}
