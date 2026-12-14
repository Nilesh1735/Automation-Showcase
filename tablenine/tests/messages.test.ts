import { describe, expect, it } from "vitest";
import { dinerMessage, dinerMessages } from "@/lib/messages";

describe("dinerMessage", () => {
  it("fills the table, restaurant and offer", () => {
    expect(dinerMessage("welcomeTitle", { table: "4" })).toBe("Welcome! You're at Table 4.");
    expect(dinerMessage("orderThanks", { restaurant: "Spice Route" })).toBe("Thank you for ordering at Spice Route.");
    expect(dinerMessage("orderOffer", { offer: "A free dessert" })).toBe("Welcome offer: A free dessert");
  });

  it("leaves a missing value out instead of printing the placeholder", () => {
    expect(dinerMessage("orderThanks")).toBe("Thank you for ordering at .");
  });

  it("has no placeholders other than the three it fills", () => {
    for (const text of Object.values(dinerMessages)) {
      expect(text.replace(/\{(restaurant|offer|table)\}/g, "")).not.toMatch(/[{}]/);
    }
  });
});
