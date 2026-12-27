import { describe, expect, it } from "vitest";
import { atNames, inviteAnswers, readCollaborators } from "@/lib/collabs";

describe("collaborators", () => {
  it("reads names with @, as links, and without repeats", () => {
    expect(readCollaborators("@Brand.One, brand_two https://www.instagram.com/brandthree/?hl=en @brand.one")).toEqual({
      names: ["brand.one", "brand_two", "brandthree"]
    });
    expect(readCollaborators("")).toEqual({ names: [] });
  });
  it("refuses more than three, odd names and the account itself", () => {
    expect(readCollaborators("a b c d")).toEqual({ problem: "Instagram allows up to 3 collaborators on a post." });
    expect(readCollaborators("brand!one")).toEqual({ problem: "brand!one isn't an Instagram username." });
    expect(readCollaborators("brand..one")).toHaveProperty("problem");
    expect(readCollaborators("x".repeat(31))).toHaveProperty("problem");
    expect(readCollaborators("@MyShop", "myshop")).toEqual({ problem: "You can't invite your own account." });
  });
  it("lists names in words", () => {
    expect(atNames(["a"])).toBe("@a");
    expect(atNames(["a", "b", "c"])).toBe("@a, @b and @c");
    expect(atNames([])).toBe("");
  });
  it("reads Meta's answers, in either spelling, and notes who isn't listed", () => {
    expect(
      inviteAnswers(
        ["one", "two", "three", "four"],
        [
          { username: "One", invite_status: "Accepted" },
          { username: "two", invite_status: "Accpeted" },
          { username: "three", invite_status: "Pending" }
        ]
      )
    ).toEqual([
      { name: "one", state: "accepted" },
      { name: "two", state: "accepted" },
      { name: "three", state: "pending" },
      { name: "four", state: "not listed" }
    ]);
  });
});
