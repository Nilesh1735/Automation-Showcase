import { describe, expect, it } from "vitest";
import { kotHeading, kotItemCount, kotNumber } from "../src/app/admin/(portal)/orders/KotTicket";
import {
  alarmBeeps,
  boardSounds,
  needsRinging,
  newOrderNotes,
  ringEveryMs,
  savedSoundOn
} from "../src/app/admin/(portal)/orders/sounds";

describe("savedSoundOn", () => {
  it("is on for every earlier choice except off", () => {
    expect(savedSoundOn("on")).toBe(true);
    expect(savedSoundOn("simple")).toBe(true);
    expect(savedSoundOn("classy")).toBe(true);
    expect(savedSoundOn("off")).toBe(false);
  });

  it("starts on on a new device", () => {
    expect(savedSoundOn(null)).toBe(true);
  });

  it("is always on on the kitchen's screen", () => {
    expect(savedSoundOn("off", true)).toBe(true);
    expect(savedSoundOn(null, true)).toBe(true);
  });
});

describe("needsRinging", () => {
  it("rings while an order is new", () => {
    expect(needsRinging([{ status: "preparing" }, { status: "placed" }])).toBe(true);
  });

  it("stops once every order is started, finished or cancelled", () => {
    expect(
      needsRinging([{ status: "preparing" }, { status: "ready" }, { status: "served" }, { status: "cancelled" }])
    ).toBe(false);
    expect(needsRinging([])).toBe(false);
  });
});

describe("alarm", () => {
  it("is high pitched and ends well before it repeats", () => {
    for (const beep of alarmBeeps) expect(beep.frequency).toBeGreaterThanOrEqual(2000);
    const end = Math.max(...alarmBeeps.map((beep) => beep.at + beep.length));
    expect(end * 1000).toBeLessThan(ringEveryMs);
  });
});

describe("KOT layout", () => {
  it("names the order type and place", () => {
    expect(kotHeading({ table_label: "4", pickup: false, room: false })).toBe("Dine In: Table 4");
    expect(kotHeading({ table_label: "101", pickup: false, room: true })).toBe("Room Service: Room 101");
    expect(kotHeading({ table_label: "Counter", pickup: true, room: false })).toBe("Pickup: Counter");
  });

  it("numbers the KOT like the order and counts every item", () => {
    expect(kotNumber(73)).toBe("073");
    expect(kotNumber(1234)).toBe("1234");
    expect(kotItemCount([{ quantity: 2 }, { quantity: 1 }])).toBe(3);
  });
});

describe("boardSounds", () => {
  it("keeps the sound on for the kitchen and the front desk", () => {
    expect(boardSounds("kitchen").locked).toBe(true);
    expect(boardSounds("cashier").locked).toBe(true);
    expect(boardSounds("manager").locked).toBe(false);
    expect(boardSounds("owner").locked).toBe(false);
  });

  it("plays the new-order sound for the front desk and managers only", () => {
    expect(boardSounds("cashier").newOrder).toBe(true);
    expect(boardSounds("manager").newOrder).toBe(true);
    expect(boardSounds("owner").newOrder).toBe(false);
    expect(boardSounds("kitchen").newOrder).toBe(false);
  });
});

describe("newOrderNotes", () => {
  it("rises to a long high note and is longer than the alarm", () => {
    const frequencies = newOrderNotes.map((note) => note.frequency);
    expect(frequencies).toEqual([...frequencies].sort((a, b) => a - b));
    const end = Math.max(...newOrderNotes.map((note) => note.at + note.length));
    const alarmEnd = Math.max(...alarmBeeps.map((beep) => beep.at + beep.length));
    expect(end).toBeGreaterThan(alarmEnd * 2);
  });
});
