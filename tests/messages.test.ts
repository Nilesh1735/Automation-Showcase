import { describe, expect, it } from "vitest";
import { dinerMessage, dinerMessages, limitMessage, waitText } from "@/lib/messages";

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

describe("waitText", () => {
  it("says a minute only when the wait is a minute or less", () => {
    expect(waitText(1)).toBe("in a minute");
    expect(waitText(60)).toBe("in a minute");
    expect(waitText(61)).toBe("in about 2 minutes");
    expect(waitText(3540)).toBe("in about 59 minutes");
  });
});

describe("limitMessage", () => {
  it("names the network, not the phone, when the network limit is hit", () => {
    for (const kind of ["code", "order", "sign_in"] as const) {
      const message = limitMessage(kind, "network", 1800);
      expect(message).toMatch(/network/);
      expect(message).not.toMatch(/phone|You've/);
      expect(message).toMatch(/in about 30 minutes/);
    }
  });

  it("speaks to the guest when their own browser hit the limit", () => {
    expect(limitMessage("order", "person", 30)).toBe(
      "You've placed a lot of orders just now. Please try again in a minute, or ask the staff."
    );
    expect(limitMessage("code", "person", 600)).toMatch(/in about 10 minutes, or order without a number/);
  });
});
