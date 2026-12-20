import { describe, expect, it } from "vitest";
import { needsRinging, savedSoundStyle, soundNotes } from "../src/app/admin/(portal)/orders/sounds";

describe("savedSoundStyle", () => {
  it("keeps a saved choice", () => {
    expect(savedSoundStyle("classy")).toBe("classy");
    expect(savedSoundStyle("simple")).toBe("simple");
    expect(savedSoundStyle("off")).toBe("off");
  });

  it("turns the old on switch into the simple sound", () => {
    expect(savedSoundStyle("on")).toBe("simple");
  });

  it("stays quiet for nothing saved or anything unknown", () => {
    expect(savedSoundStyle(null)).toBe("off");
    expect(savedSoundStyle("loud")).toBe("off");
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

describe("soundNotes", () => {
  it("fits each sound inside the gap before it repeats", () => {
    for (const notes of Object.values(soundNotes)) {
      const end = Math.max(...notes.map((note) => note.at + note.length));
      expect(end).toBeLessThan(5);
    }
  });
});
