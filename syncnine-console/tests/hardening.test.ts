import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Check, memoryGate, resetLocalHits, takeHits } from "@/lib/limiter";

describe("the limiter's memory gate", () => {
  const check: Check = { scope: "network", visitor: "v1", limit: { perMinute: 3, perHour: 20 } };
  const client = () => ({ rpc: vi.fn(async () => ({ data: { ok: true, ids: [1] }, error: null })) });
  const minute = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);

  beforeEach(() => resetLocalHits());

  it("stops a flood from one network before it reaches the database", async () => {
    const db = client();
    for (let index = 0; index < 3; index += 1)
      expect((await takeHits(db, "sign_in", [check], minute + index)).ok).toBe(true);
    const refused = await takeHits(db, "sign_in", [check], minute + 30_000);
    expect(refused).toEqual({ ok: false, scope: "network", retryAfterSeconds: 30 });
    for (let index = 0; index < 50; index += 1) await takeHits(db, "sign_in", [check], minute + 31_000);
    expect(db.rpc).toHaveBeenCalledTimes(3);
  });

  it("lets the network try again the next minute, and counts each network and kind apart", async () => {
    const db = client();
    for (let index = 0; index < 4; index += 1) await takeHits(db, "sign_in", [check], minute);
    expect((await takeHits(db, "sign_in", [check], minute + 60_000)).ok).toBe(true);
    expect((await takeHits(db, "pay", [check], minute)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [{ ...check, visitor: "v2" }], minute)).ok).toBe(true);
  });

  it("gives back sign-ins that worked, so a team can sign in together from one place", async () => {
    const db = client();
    for (let index = 0; index < 8; index += 1) {
      const pass = await takeHits(db, "sign_in", [check], minute + index);
      expect(pass.ok).toBe(true);
      if (pass.ok) await pass.release();
    }
    for (let index = 0; index < 2; index += 1) await takeHits(db, "sign_in", [check], minute + 20);
    expect((await takeHits(db, "sign_in", [check], minute + 21)).ok).toBe(true);
    expect((await takeHits(db, "sign_in", [check], minute + 22)).ok).toBe(false);
  });
});

describe("the memory gate on public lookups", () => {
  beforeEach(() => resetLocalHits());

  it("refuses a network after its limit for the rest of the minute, then lets it in again", () => {
    const minute = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);
    for (let index = 0; index < 3; index += 1) expect(memoryGate("licence", "203.0.113.9", 3, minute)).toBe(true);
    expect(memoryGate("licence", "203.0.113.9", 3, minute + 59_000)).toBe(false);
    expect(memoryGate("licence", "203.0.113.10", 3, minute)).toBe(true);
    expect(memoryGate("pay_page", "203.0.113.9", 3, minute)).toBe(true);
    expect(memoryGate("licence", "203.0.113.9", 3, minute + 60_000)).toBe(true);
  });

  it("counts an IPv6 visitor by its /64, so changing the last part doesn't help", () => {
    expect(memoryGate("licence", "2001:db8:1:2::1", 1)).toBe(true);
    expect(memoryGate("licence", "2001:db8:1:2::ffff", 1)).toBe(false);
  });
});
