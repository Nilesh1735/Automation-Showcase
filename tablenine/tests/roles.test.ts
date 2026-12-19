import { describe, expect, it } from "vitest";
import { canFrontDesk, canManage, roleNames, staffRoles } from "@/lib/roles";

describe("roles", () => {
  it("lets only owners and managers manage", () => {
    expect(staffRoles.map((role) => [role, canManage(role)])).toEqual([
      ["owner", true],
      ["manager", true],
      ["cashier", false],
      ["kitchen", false]
    ]);
  });

  it("lets owners, managers and cashiers work the front desk, not the kitchen", () => {
    expect(staffRoles.map((role) => [role, canFrontDesk(role)])).toEqual([
      ["owner", true],
      ["manager", true],
      ["cashier", true],
      ["kitchen", false]
    ]);
  });

  it("names every role", () => {
    for (const role of staffRoles) expect(roleNames[role]).toBeTruthy();
    expect(Object.keys(roleNames).sort()).toEqual([...staffRoles].sort());
  });
});
