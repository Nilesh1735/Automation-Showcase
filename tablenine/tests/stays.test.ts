import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSettings, getTableByCode } from "@/lib/data";
import { takeVisitorHit } from "@/lib/ratelimit";
import { stayFromProof, stayIsOpen, verifyRoomPin } from "@/lib/stays";

const rpc = vi.fn();
const stayRow = vi.fn();
const filters: unknown[][] = [];
const query = {
  select: () => query,
  eq: (...args: unknown[]) => {
    filters.push(["eq", ...args]);
    return query;
  },
  is: (...args: unknown[]) => {
    filters.push(["is", ...args]);
    return query;
  },
  maybeSingle: () => stayRow()
};
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ rpc, from: () => query }) }));
vi.mock("@/lib/data", () => ({ getSettings: vi.fn(), getTableByCode: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ takeVisitorHit: vi.fn() }));

const code = "a".repeat(24);
const tableId = "22222222-2222-4222-8222-222222222222";
const otherTable = "33333333-3333-4333-8333-333333333333";
const stay = "44444444-4444-4444-8444-444444444444";
const otherStay = "55555555-5555-4555-8555-555555555555";
const release = vi.fn(async () => {});
const day = 24 * 60 * 60 * 1000;

const wrongText = "That PIN didn't work. Check it, or ask the front desk for a new PIN.";
const proofOf = (generation = 1) => ({ stayId: stay, generation });

async function proofFor() {
  const result = await verifyRoomPin(code, "1234");
  if (!result.ok) throw new Error(result.error);
  return result.value.proof;
}

beforeEach(() => {
  vi.stubEnv("OTP_SECRET", "test-secret");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
  rpc.mockReset();
  release.mockClear();
  rpc.mockResolvedValue({ data: [{ result: "ok", stay_id: stay, generation: 1 }], error: null });
  stayRow.mockReset();
  filters.length = 0;
  vi.mocked(getTableByCode).mockResolvedValue({ id: tableId, room: true } as never);
  vi.mocked(getSettings).mockResolvedValue({ pay_at_checkout: true } as never);
  vi.mocked(takeVisitorHit).mockResolvedValue({ ok: true, release });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("stayFromProof", () => {
  it("returns the stay for a proof made by verifyRoomPin", async () => {
    expect(await stayFromProof(await proofFor(), tableId)).toEqual(proofOf());
  });

  it("returns null for another room", async () => {
    expect(await stayFromProof(await proofFor(), otherTable)).toBeNull();
  });

  it("returns null when the stay id, expiry, PIN generation or signature is changed", async () => {
    const [expires, id, gen, signed] = (await proofFor()).split(".") as [string, string, string, string];
    expect(await stayFromProof(`${expires}.${otherStay}.${gen}.${signed}`, tableId)).toBeNull();
    expect(await stayFromProof(`${Number(expires) + 1}.${id}.${gen}.${signed}`, tableId)).toBeNull();
    expect(await stayFromProof(`${expires}.${id}.2.${signed}`, tableId)).toBeNull();
    expect(await stayFromProof(`${expires}.${id}.0.${signed}`, tableId)).toBeNull();
    expect(await stayFromProof(`${expires}.${id}.${signed}`, tableId)).toBeNull();
    const flipped = `${signed.startsWith("0") ? "1" : "0"}${signed.slice(1)}`;
    expect(await stayFromProof(`${expires}.${id}.${gen}.${flipped}`, tableId)).toBeNull();
    expect(await stayFromProof(`${expires}.${id}.${gen}.${signed}`, tableId)).toEqual(proofOf());
  });

  it("carries the PIN generation the database answered with", async () => {
    rpc.mockResolvedValue({ data: [{ result: "ok", stay_id: stay, generation: 3 }], error: null });
    expect(await stayFromProof(await proofFor(), tableId)).toEqual(proofOf(3));
  });

  it("returns null once the proof has expired", async () => {
    const proof = await proofFor();
    vi.setSystemTime(Date.now() + day - 1000);
    expect(await stayFromProof(proof, tableId)).toEqual(proofOf());
    vi.setSystemTime(Date.now() + 2000);
    expect(await stayFromProof(proof, tableId)).toBeNull();
  });

  it("returns null when signed with another secret", async () => {
    const proof = await proofFor();
    vi.stubEnv("OTP_SECRET", "another-secret");
    expect(await stayFromProof(proof, tableId)).toBeNull();
  });

  it("returns null without a secret", async () => {
    const proof = await proofFor();
    vi.stubEnv("OTP_SECRET", "");
    expect(await stayFromProof(proof, tableId)).toBeNull();
  });

  it("returns null for junk, empty, non-string and over-long input", async () => {
    const proof = await proofFor();
    for (const input of ["", "junk", "a.b.c", `${proof}0`, `${proof}${"0".repeat(10_000)}`, "x".repeat(100_000)])
      expect(await stayFromProof(input, tableId)).toBeNull();
    for (const input of [undefined, null, 42, {}, [proof], true])
      expect(await stayFromProof(input, tableId)).toBeNull();
  });
});

describe("verifyRoomPin", () => {
  it("gives the same error for a wrong PIN and a room that isn't checked in", async () => {
    rpc.mockResolvedValue({ data: [{ result: "wrong", stay_id: null }], error: null });
    const wrong = await verifyRoomPin(code, "1234");
    rpc.mockResolvedValue({ data: [{ result: "none", stay_id: null }], error: null });
    const none = await verifyRoomPin(code, "1234");
    expect(wrong).toEqual({ ok: false, error: wrongText });
    expect(none).toEqual(wrong);
  });

  it("takes at least a quarter second over every wrong answer, so timing doesn't show a taken room", async () => {
    rpc.mockResolvedValue({ data: [{ result: "none", stay_id: null }], error: null });
    const started = performance.now();
    await verifyRoomPin(code, "1234");
    expect(performance.now() - started).toBeGreaterThanOrEqual(240);
  });

  it("answers a locked PIN like a wrong one, so the QR never tells whether a room is taken", async () => {
    rpc.mockResolvedValue({ data: [{ result: "locked", stay_id: null }], error: null });
    expect(await verifyRoomPin(code, "1234")).toEqual({ ok: false, error: wrongText });
  });

  it("treats an ok answer without a PIN generation as a wrong PIN", async () => {
    for (const generation of [undefined, null, 0, -1, 1.5, "1"]) {
      rpc.mockResolvedValue({ data: [{ result: "ok", stay_id: stay, generation }], error: null });
      expect(await verifyRoomPin(code, "1234")).toEqual({ ok: false, error: wrongText });
    }
  });

  it("refuses a malformed PIN without calling the database or the limiter", async () => {
    for (const pin of ["123", "12345", "12a4", "", " 123", "١٢٣٤"]) {
      const result = await verifyRoomPin(code, pin);
      expect(result).toEqual({ ok: false, error: "Enter the 4-digit PIN from the front desk." });
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(takeVisitorHit).not.toHaveBeenCalled();
  });

  it("refuses a bad table code without calling the database", async () => {
    const result = await verifyRoomPin("nope", "1234");
    expect(result.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("makes no database call when the limiter refuses", async () => {
    vi.mocked(takeVisitorHit).mockResolvedValue({ ok: false, scope: "person", retryAfterSeconds: 600 });
    const result = await verifyRoomPin(code, "1234");
    expect(result).toEqual({
      ok: false,
      error: "Too many PIN tries. Please try again in about 10 minutes, or ask the front desk."
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("words a limiter that could not check differently", async () => {
    vi.mocked(takeVisitorHit).mockResolvedValue({ ok: false, scope: "busy", retryAfterSeconds: 30 });
    const result = await verifyRoomPin(code, "1234");
    expect(result).toEqual({
      ok: false,
      error: "We can't check PINs just now. Please try again in a minute, or pay now."
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses when the room bill is off or the room is not a room", async () => {
    vi.mocked(getSettings).mockResolvedValue({ pay_at_checkout: false } as never);
    expect((await verifyRoomPin(code, "1234")).ok).toBe(false);
    vi.mocked(getSettings).mockResolvedValue({ pay_at_checkout: true } as never);
    vi.mocked(getTableByCode).mockResolvedValue({ id: tableId, room: false } as never);
    expect((await verifyRoomPin(code, "1234")).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses without OTP_SECRET", async () => {
    vi.stubEnv("OTP_SECRET", "");
    expect(await verifyRoomPin(code, "1234")).toEqual({
      ok: false,
      error: "The room bill isn't set up yet. Please pay now."
    });
  });

  it("releases the hit on a database error and on success, but not on a wrong PIN", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await verifyRoomPin(code, "1234")).toEqual({
      ok: false,
      error: "We couldn't check the PIN. Please try again."
    });
    expect(release).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ data: [{ result: "wrong", stay_id: null }], error: null });
    await verifyRoomPin(code, "1234");
    expect(release).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ data: [{ result: "ok", stay_id: stay, generation: 1 }], error: null });
    await verifyRoomPin(code, "1234");
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("treats an ok answer with a malformed stay id as a wrong PIN", async () => {
    rpc.mockResolvedValue({ data: [{ result: "ok", stay_id: "not-a-uuid" }], error: null });
    expect(await verifyRoomPin(code, "1234")).toEqual({ ok: false, error: wrongText });
  });

  it("asks the database about this room and PIN", async () => {
    await verifyRoomPin(code, "1234");
    expect(rpc).toHaveBeenCalledWith("check_stay_pin", { p_table: tableId, p_guess: "1234" });
  });
});

describe("stayIsOpen", () => {
  it("accepts an open stay in this room whose PIN generation matches", async () => {
    stayRow.mockResolvedValue({ data: { id: stay, stay_pins: { generation: 2 } }, error: null });
    expect(await stayIsOpen(proofOf(2), tableId)).toBe(true);
    expect(filters).toEqual([
      ["eq", "id", stay],
      ["eq", "table_id", tableId],
      ["is", "closed_at", null]
    ]);
  });

  it("refuses a proof from before the front desk made a new PIN", async () => {
    stayRow.mockResolvedValue({ data: { id: stay, stay_pins: [{ generation: 3 }] }, error: null });
    expect(await stayIsOpen(proofOf(2), tableId)).toBe(false);
  });

  it("refuses a closed or missing stay, a missing PIN and a database error", async () => {
    stayRow.mockResolvedValue({ data: null, error: null });
    expect(await stayIsOpen(proofOf(), tableId)).toBe(false);
    stayRow.mockResolvedValue({ data: { id: stay, stay_pins: null }, error: null });
    expect(await stayIsOpen(proofOf(), tableId)).toBe(false);
    stayRow.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await stayIsOpen(proofOf(), tableId)).toBe(false);
  });
});
