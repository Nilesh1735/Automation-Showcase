import { describe, expect, it } from "vitest";
import { mergeChanged } from "../src/app/admin/(portal)/orders/merge";

const order = (id: string, minute: number, status = "placed") => ({
  id,
  status,
  created_at: `2026-12-16T05:${String(minute).padStart(2, "0")}:00.000+00:00`
});
const today = "2026-12-15T18:30:00.000Z";

describe("mergeChanged", () => {
  it("replaces changed orders, adds new ones and keeps the rest, newest first", () => {
    const list = [order("b", 20), order("a", 10)];
    const merged = mergeChanged(list, ["a", "c"], [order("a", 10, "ready"), order("c", 30)], today);
    expect(merged.map((item) => [item.id, item.status])).toEqual([
      ["c", "placed"],
      ["b", "placed"],
      ["a", "ready"]
    ]);
  });

  it("drops a changed order that is gone or from another day", () => {
    const list = [order("a", 10), order("b", 20)];
    expect(mergeChanged(list, ["a"], [], today).map((item) => item.id)).toEqual(["b"]);
    const old = { id: "c", status: "placed", created_at: "2026-12-14T05:00:00.000+00:00" };
    expect(mergeChanged(list, ["c"], [old], today).map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("ignores rows it didn't ask for", () => {
    expect(mergeChanged([], ["a"], [order("a", 1), order("x", 2)], today).map((item) => item.id)).toEqual(["a"]);
  });
});
