import { describe, expect, it } from "vitest";
import {
  type ChoiceGroup,
  cartLineKey,
  choiceLines,
  choicesToText,
  columnNames,
  fitText,
  maxChoicesLength,
  finishedName,
  maxChoiceGroups,
  maxChoiceOptions,
  parseChoicesText,
  pickupStatus,
  placeName,
  type PricedItem,
  priceCart,
  readChoices,
  resolveChoices,
  dinerStatus,
  orderStatuses,
  statusNames
} from "@/lib/core";
import { codeLimitError, tableOrderLimitReached } from "@/lib/diner";

const parse = (text: string) => {
  const result = parseChoicesText(text);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const fail = (text: string) => {
  const result = parseChoicesText(text);
  if (result.ok) throw new Error("expected an error");
  return result.error;
};

const groups: ChoiceGroup[] = [
  {
    name: "Size",
    pick: "one",
    required: true,
    options: [
      { name: "Regular", price_paise: 0 },
      { name: "Large", price_paise: 4000 }
    ]
  },
  {
    name: "Milk",
    pick: "one",
    required: false,
    options: [
      { name: "Oat", price_paise: 3000 },
      { name: "Soy", price_paise: 2500 }
    ]
  },
  {
    name: "Extras",
    pick: "any",
    required: false,
    options: [
      { name: "Shot", price_paise: 2000 },
      { name: "Syrup", price_paise: 1500 },
      { name: "Cream", price_paise: 0 }
    ]
  }
];

describe("parseChoicesText", () => {
  it("returns an empty list for empty or blank input", () => {
    expect(parse("")).toEqual([]);
    expect(parse("  \n \r\n  ")).toEqual([]);
  });

  it("parses a required pick-one group with and without prices", () => {
    expect(parse("Size: Regular, Large +40")).toEqual([
      {
        name: "Size",
        pick: "one",
        required: true,
        options: [
          { name: "Regular", price_paise: 0 },
          { name: "Large", price_paise: 4000 }
        ]
      }
    ]);
  });

  it("reads (optional) and (any) markers case-insensitively", () => {
    const value = parse("Milk (optional): Oat +30\nExtras (ANY): Shot +20\nBase (Optional) : Thin");
    expect(value[0]).toMatchObject({ name: "Milk", pick: "one", required: false });
    expect(value[1]).toMatchObject({ name: "Extras", pick: "any", required: false });
    expect(value[2]).toMatchObject({ name: "Base", pick: "one", required: false });
  });

  it("only treats a marker at the end of the name", () => {
    expect(parse("Any (any) thing: A")[0]).toMatchObject({ name: "Any (any) thing", pick: "one", required: true });
  });

  it("accepts decimal, rupee-sign and comma prices", () => {
    const [group] = parse("Size: A +40.5, B + ₹12, C +1000, D +0.5");
    expect(group?.options.map((o) => o.price_paise)).toEqual([4050, 1200, 100000, 50]);
  });

  it("accepts the 10000 rupee cap and rejects above it", () => {
    expect(parse("S: A +10000")[0]?.options[0]?.price_paise).toBe(1_000_000);
    expect(fail("S: A +10000.01")).toMatch(/extra prices/);
  });

  it("handles CRLF line breaks and skips blank lines", () => {
    expect(parse("A: x\r\n\r\nB: y")).toHaveLength(2);
  });

  it("keeps unicode and emoji names", () => {
    expect(parse("चाय: मसाला, अदरक +5")[0]?.options[1]).toEqual({ name: "अदरक", price_paise: 500 });
  });

  it("errors when a line has no colon, naming the line", () => {
    expect(fail("Size: A\nOops")).toMatch(/^Choices line 2: write it like/);
  });

  it("errors on an empty group name", () => {
    expect(fail(": A, B")).toMatch(/line 1: give the choice a name/);
    expect(fail("(any): A")).toMatch(/give the choice a name/);
  });

  it("errors on a group name over 40 characters, accepts exactly 40", () => {
    expect(fail(`${"x".repeat(41)}: A`)).toMatch(/name of up to 40/);
    expect(parse(`${"x".repeat(40)}: A`)).toHaveLength(1);
  });

  it("errors on a duplicate group name, case-insensitively", () => {
    expect(fail("Size: A\nsize: B")).toMatch(/line 2: "size" is already used/);
    expect(fail("Size: A\nSize (any): B")).toMatch(/already used/);
  });

  it("errors when there are no options", () => {
    expect(fail("Size:")).toMatch(/list 1 to 12 options/);
    expect(fail("Size: , ,")).toMatch(/list 1 to 12 options/);
  });

  it("allows 12 options and rejects 13", () => {
    const twelve = Array.from({ length: maxChoiceOptions }, (_, i) => `o${i}`).join(", ");
    expect(parse(`S: ${twelve}`)[0]?.options).toHaveLength(12);
    expect(fail(`S: ${twelve}, o12`)).toMatch(/list 1 to 12 options/);
  });

  it("allows 6 groups and rejects 7", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `G${i}: a`).join("\n");
    expect(parse(lines(maxChoiceGroups))).toHaveLength(6);
    expect(fail(lines(maxChoiceGroups + 1))).toMatch(/at most 6 lines/);
  });

  it("errors on an option name over 40 characters, accepts exactly 40", () => {
    expect(fail(`S: ${"y".repeat(41)}`)).toMatch(/each option needs a name/);
    expect(parse(`S: ${"y".repeat(40)}`)).toHaveLength(1);
  });

  it("errors on a priced option with no name", () => {
    expect(fail("S: +40")).toMatch(/each option needs a name/);
  });

  it("errors on a malformed price", () => {
    expect(fail("S: Large +1.234")).toMatch(/extra prices/);
    expect(fail("S: Large +1.2.3")).toMatch(/extra prices/);
  });

  it("errors on a non-numeric price", () => {
    expect(fail("S: Large +abc")).toMatch(/extra prices/);
    expect(fail("S: Coffee + cake")).toMatch(/extra prices/);
  });

  it("splits on commas, so a thousands separator cannot be used in a price", () => {
    expect(parse("S: A +1,000")[0]?.options).toEqual([
      { name: "A", price_paise: 100 },
      { name: "000", price_paise: 0 }
    ]);
  });

  it("errors on a negative price instead of saving it at zero", () => {
    expect(fail("S: Large -40")).toMatch(/extra prices/);
    expect(fail("S: Large - ₹40")).toMatch(/extra prices/);
    expect(parse("S: Add-on")[0]?.options[0]).toEqual({ name: "Add-on", price_paise: 0 });
  });

  it("errors on duplicate option names, case-insensitively, even with different prices", () => {
    expect(fail("S: Large, large +10")).toMatch(/"large" is listed twice/);
  });

  it("allows the same option name in different groups", () => {
    expect(parse("A: Hot\nB: Hot")).toHaveLength(2);
  });

  it("strips hidden characters from names", () => {
    expect(parse("Si\u200bze: Reg\u202eular")[0]).toMatchObject({ name: "Size", options: [{ name: "Regular" }] });
  });

  it("uses only the first colon", () => {
    expect(parse("Time: 10:30, 11:00")[0]?.options.map((o) => o.name)).toEqual(["10:30", "11:00"]);
  });
});

describe("choicesToText", () => {
  it("is empty for no groups", () => {
    expect(choicesToText([])).toBe("");
  });

  it("writes markers and prices", () => {
    expect(choicesToText(groups)).toBe(
      "Size: Regular, Large +40\nMilk (optional): Oat +30, Soy +25\nExtras (any): Shot +20, Syrup +15, Cream"
    );
  });

  it("round trips through parseChoicesText", () => {
    expect(parse(choicesToText(groups))).toEqual(groups);
  });

  it("round trips fractional rupee prices", () => {
    const value = parse("S: A +40.5, B +0.05");
    expect(parse(choicesToText(value))).toEqual(value);
  });

  it("round trips from text to text", () => {
    const text = "Size: Regular, Large +40\nMilk (optional): Oat +30";
    expect(choicesToText(parse(text))).toBe(text);
  });

  it("an (any) group is not required whatever its flag says", () => {
    const text = choicesToText([{ name: "X", pick: "any", required: true, options: [{ name: "a", price_paise: 0 }] }]);
    expect(text).toBe("X (any): a");
  });
});

describe("readChoices", () => {
  it("returns [] for non-arrays", () => {
    for (const junk of [null, undefined, 5, "text", {}, true, () => 1]) expect(readChoices(junk)).toEqual([]);
  });

  it("returns well-formed groups unchanged", () => {
    expect(readChoices(groups)).toEqual(groups);
  });

  it("counts junk entries toward the 6-group limit before dropping them", () => {
    const good = { name: "Good", options: [{ name: "a", price_paise: 0 }] };
    expect(readChoices([null, null, null, null, null, null, good])).toEqual([]);
    expect(readChoices([null, null, null, null, null, good])).toHaveLength(1);
  });

  it("drops junk entries and groups without a name or usable options", () => {
    const value = readChoices([
      null,
      { name: "", options: [{ name: "a", price_paise: 0 }] },
      { name: 5, options: [{ name: "a", price_paise: 0 }] },
      { name: "NoOptions" },
      { name: "Good", options: [{ name: "a", price_paise: 0 }] }
    ]);
    expect(value.map((g) => g.name)).toEqual(["Good"]);
  });

  it("drops options with a bad price or name but keeps the rest", () => {
    const [group] = readChoices([
      {
        name: "S",
        options: [
          { name: "ok", price_paise: 100 },
          { name: "neg", price_paise: -5 },
          { name: "frac", price_paise: 1.5 },
          { name: "nan", price_paise: "abc" },
          { name: "undef" },
          { name: " ", price_paise: 0 },
          { name: 3, price_paise: 0 }
        ]
      }
    ]);
    expect(group?.options).toEqual([{ name: "ok", price_paise: 100 }]);
  });

  it("defaults pick to one and required to false, trims names", () => {
    expect(
      readChoices([{ name: " S ", pick: "weird", required: "yes", options: [{ name: " a ", price_paise: 0 }] }])
    ).toEqual([{ name: "S", pick: "one", required: false, options: [{ name: "a", price_paise: 0 }] }]);
  });

  it("keeps at most 6 groups and 12 options", () => {
    const many = Array.from({ length: 9 }, (_, g) => ({
      name: `G${g}`,
      options: Array.from({ length: 20 }, (_, o) => ({ name: `o${o}`, price_paise: 0 }))
    }));
    const value = readChoices(many);
    expect(value).toHaveLength(6);
    expect(value[0]?.options).toHaveLength(12);
  });
});

describe("resolveChoices", () => {
  const pick = (group: string, option: string) => ({ group, option });

  it("returns an empty result for a dish with no choices", () => {
    expect(resolveChoices([])).toEqual({ extra: 0, summary: "", key: "" });
    expect(resolveChoices([], [])).toEqual({ extra: 0, summary: "", key: "" });
  });

  it("rejects picks on a dish with no choices", () => {
    expect(resolveChoices([], [pick("Size", "Large")])).toBeNull();
  });

  it("requires a pick for required groups", () => {
    expect(resolveChoices(groups, [])).toBeNull();
    expect(resolveChoices(groups)).toBeNull();
    expect(resolveChoices(groups, [pick("Milk", "Oat")])).toBeNull();
  });

  it("allows skipping optional and any groups", () => {
    expect(resolveChoices(groups, [pick("Size", "Regular")])).toEqual({
      extra: 0,
      summary: "Size: Regular",
      key: "0.0"
    });
  });

  it("sums extras across groups", () => {
    const result = resolveChoices(groups, [
      pick("Size", "Large"),
      pick("Milk", "Soy"),
      pick("Extras", "Shot"),
      pick("Extras", "Syrup")
    ]);
    expect(result?.extra).toBe(4000 + 2500 + 2000 + 1500);
    expect(result?.summary).toBe("Size: Large · Milk: Soy · Extras: Shot, Syrup");
  });

  it("rejects two picks in a pick-one group", () => {
    expect(resolveChoices(groups, [pick("Size", "Regular"), pick("Size", "Large")])).toBeNull();
    expect(resolveChoices(groups, [pick("Size", "Regular"), pick("Milk", "Oat"), pick("Milk", "Soy")])).toBeNull();
  });

  it("allows many picks in an any group", () => {
    const result = resolveChoices(groups, [
      pick("Size", "Regular"),
      pick("Extras", "Shot"),
      pick("Extras", "Syrup"),
      pick("Extras", "Cream")
    ]);
    expect(result?.summary).toBe("Size: Regular · Extras: Shot, Syrup, Cream");
  });

  it("rejects an unknown group or option", () => {
    expect(resolveChoices(groups, [pick("Size", "Regular"), pick("Nope", "x")])).toBeNull();
    expect(resolveChoices(groups, [pick("Size", "Huge")])).toBeNull();
    expect(resolveChoices(groups, [pick("Size", "Regular"), pick("Milk", "Almond")])).toBeNull();
  });

  it("matches names exactly, so case differences are rejected", () => {
    expect(resolveChoices(groups, [pick("size", "Regular")])).toBeNull();
    expect(resolveChoices(groups, [pick("Size", "regular")])).toBeNull();
  });

  it("does not double count the same pick sent twice", () => {
    const result = resolveChoices(groups, [pick("Size", "Large"), pick("Size", "Large")]);
    expect(result).toEqual({ extra: 4000, summary: "Size: Large", key: "0.1" });
  });

  it("gives the same summary, extra and key whatever the order of picks", () => {
    const a = resolveChoices(groups, [
      pick("Size", "Large"),
      pick("Milk", "Oat"),
      pick("Extras", "Syrup"),
      pick("Extras", "Shot")
    ]);
    const b = resolveChoices(groups, [
      pick("Extras", "Shot"),
      pick("Extras", "Syrup"),
      pick("Milk", "Oat"),
      pick("Size", "Large")
    ]);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
    expect(a?.key).toBe("0.1,1.0,2.0,2.1");
  });

  it("gives different keys to different picks", () => {
    const a = resolveChoices(groups, [pick("Size", "Regular")]);
    const b = resolveChoices(groups, [pick("Size", "Large")]);
    expect(a?.key).not.toBe(b?.key);
  });

  it("does not trust prototype-style names", () => {
    expect(resolveChoices(groups, [pick("__proto__", "x"), pick("Size", "Regular")])).toBeNull();
  });
});

describe("cartLineKey", () => {
  it("is the item id with no choices", () => {
    expect(cartLineKey("item1", null)).toBe("item1");
    expect(cartLineKey("item1", { extra: 0, summary: "", key: "" })).toBe("item1");
  });

  it("adds the choice key after a tilde", () => {
    expect(cartLineKey("item1", { extra: 0, summary: "Large", key: "0.1" })).toBe("item1~0.1");
  });

  it("differs by item and by key", () => {
    const r = { extra: 0, summary: "", key: "0.0" };
    expect(cartLineKey("a", r)).not.toBe(cartLineKey("b", r));
    expect(cartLineKey("a", r)).not.toBe(cartLineKey("a", { ...r, key: "0.1" }));
  });
});

describe("priceCart with choices", () => {
  const menu: PricedItem[] = [
    { id: "latte", name: "Latte", veg: true, price_paise: 15000, available: true, choices: groups },
    { id: "cake", name: "Cake", veg: true, price_paise: 9000, available: true },
    { id: "gone", name: "Gone", veg: true, price_paise: 5000, available: false, choices: groups }
  ];
  const regular = [{ group: "Size", option: "Regular" }];
  const large = [{ group: "Size", option: "Large" }];

  it("adds extras to the unit price and records the summary", () => {
    const priced = priceCart(
      [{ itemId: "latte", quantity: 2, choices: [...large, { group: "Milk", option: "Oat" }] }],
      menu,
      0
    );
    expect(priced.lines).toEqual([
      {
        menu_item_id: "latte",
        name: "Latte",
        veg: true,
        unit_price_paise: 15000 + 4000 + 3000,
        quantity: 2,
        choices: "Size: Large · Milk: Oat"
      }
    ]);
    expect(priced.subtotal).toBe(22000 * 2);
    expect(priced.changed).toEqual([]);
    expect(priced.unavailable).toEqual([]);
  });

  it("keeps the same dish with different choices on separate lines", () => {
    const priced = priceCart(
      [
        { itemId: "latte", quantity: 1, choices: regular },
        { itemId: "latte", quantity: 1, choices: large }
      ],
      menu,
      0
    );
    expect(priced.lines).toHaveLength(2);
    expect(priced.lines.map((l) => l.unit_price_paise)).toEqual([15000, 19000]);
  });

  it("merges the same dish with the same choices, whatever the pick order", () => {
    const priced = priceCart(
      [
        {
          itemId: "latte",
          quantity: 1,
          choices: [...large, { group: "Extras", option: "Shot" }, { group: "Extras", option: "Syrup" }]
        },
        {
          itemId: "latte",
          quantity: 2,
          choices: [{ group: "Extras", option: "Syrup" }, { group: "Extras", option: "Shot" }, ...large]
        }
      ],
      menu,
      0
    );
    expect(priced.lines).toHaveLength(1);
    expect(priced.lines[0]?.quantity).toBe(3);
  });

  it("merges plain dishes without cutting them, and counts the units", () => {
    const priced = priceCart(
      [
        { itemId: "cake", quantity: 30 },
        { itemId: "cake", quantity: 30 }
      ],
      menu,
      0
    );
    expect(priced.lines).toEqual([expect.objectContaining({ menu_item_id: "cake", quantity: 60, choices: "" })]);
    expect(priced.units).toBe(60);
  });

  it("reports a dish whose choices no longer fit in changed, once, and drops its lines", () => {
    const priced = priceCart(
      [
        { itemId: "latte", quantity: 1, choices: [{ group: "Size", option: "Jumbo" }] },
        { itemId: "latte", quantity: 1 },
        { itemId: "latte", quantity: 1, choices: regular },
        { itemId: "cake", quantity: 1 }
      ],
      menu,
      0
    );
    expect(priced.changed).toEqual(["Latte"]);
    expect(priced.lines.map((l) => l.menu_item_id)).toEqual(["latte", "cake"]);
    expect(priced.lines[0]?.choices).toBe("Size: Regular");
  });

  it("reports picks sent for a dish that has no choices as changed", () => {
    const priced = priceCart([{ itemId: "cake", quantity: 1, choices: large }], menu, 0);
    expect(priced.changed).toEqual(["Cake"]);
    expect(priced.lines).toEqual([]);
  });

  it("still reports unavailable and unknown dishes, ahead of choice checks", () => {
    const priced = priceCart(
      [
        { itemId: "gone", quantity: 1, choices: regular },
        { itemId: "gone", quantity: 1 },
        { itemId: "ghost", quantity: 1 },
        { itemId: "cake", quantity: 1 }
      ],
      menu,
      0
    );
    expect(priced.unavailable).toEqual(["Gone", "An item"]);
    expect(priced.changed).toEqual([]);
    expect(priced.lines).toHaveLength(1);
  });

  it("ignores bad quantities and handles malformed stored choices as none", () => {
    const odd: PricedItem[] = [{ id: "x", name: "X", veg: false, price_paise: 100, available: true, choices: "junk" }];
    const priced = priceCart(
      [
        { itemId: "x", quantity: 0 },
        { itemId: "x", quantity: Number.NaN },
        { itemId: "x", quantity: 2.9 }
      ],
      odd,
      0
    );
    expect(priced.lines).toEqual([expect.objectContaining({ quantity: 2, unit_price_paise: 100 })]);
  });

  it("applies tax on the subtotal including extras", () => {
    const priced = priceCart([{ itemId: "latte", quantity: 1, choices: large }], menu, 10);
    expect(priced.subtotal).toBe(19000);
    expect(priced.tax).toBe(1900);
    expect(priced.total).toBe(20900);
  });

  it("returns empty results for an empty cart", () => {
    expect(priceCart([], menu, 5)).toMatchObject({ lines: [], unavailable: [], changed: [], subtotal: 0, total: 0 });
  });
});

describe("pickup wording", () => {
  it("pickupStatus covers every status and only changes ready and served", () => {
    expect(Object.keys(pickupStatus).sort()).toEqual([...orderStatuses].sort());
    expect(pickupStatus.ready).toMatch(/collect it/);
    expect(pickupStatus.ready).not.toMatch(/counter/i);
    expect(pickupStatus.served).toBe("Collected. Enjoy!");
    for (const status of ["placed", "preparing", "cancelled"] as const)
      expect(pickupStatus[status]).toBe(dinerStatus[status]);
    expect(pickupStatus.served).not.toBe(dinerStatus.served);
  });

  it("finishedName is Collected for pickup and Served for tables", () => {
    expect(finishedName(true)).toBe("Collected");
    expect(finishedName(false)).toBe(statusNames.served);
    expect(finishedName(false)).toBe("Served");
  });

  it("placeName prefixes Table only for tables", () => {
    expect(placeName("4", false)).toBe("Table 4");
    expect(placeName("Counter", true)).toBe("Counter");
    expect(placeName("", false)).toBe("Table ");
  });
});

describe("pickup-aware limits", () => {
  it("allows a pickup point more orders than a table", () => {
    expect(tableOrderLimitReached(15, false)).toBe(true);
    expect(tableOrderLimitReached(15, true)).toBe(false);
    expect(tableOrderLimitReached(14)).toBe(false);
    expect(tableOrderLimitReached(119, true)).toBe(false);
    expect(tableOrderLimitReached(120, true)).toBe(true);
  });

  it("allows a pickup point more codes than a table (behaviour only, not wording)", () => {
    const counts = { phone: 1, table: 31, site: 1 };
    expect(codeLimitError(counts, { pickup: false })).not.toBeNull();
    expect(codeLimitError(counts, { pickup: true })).toBeNull();
    expect(codeLimitError({ ...counts, table: 151 }, { pickup: true })).not.toBeNull();
    expect(codeLimitError({ phone: 1, table: 30, site: 1 })).toBeNull();
    expect(codeLimitError({ phone: 1, table: 31, site: 1 })).not.toBeNull();
  });
});

describe("choice summaries for the kitchen", () => {
  const pick = (group: string, option: string) => ({ group, option });
  const cafe: ChoiceGroup[] = [
    {
      name: "Size",
      pick: "one",
      required: true,
      options: [
        { name: "Regular", price_paise: 0 },
        { name: "Large", price_paise: 4000 }
      ]
    },
    {
      name: "Milk",
      pick: "one",
      required: true,
      options: [
        { name: "Regular", price_paise: 0 },
        { name: "Oat", price_paise: 3000 }
      ]
    },
    { name: "Extras", pick: "any", required: false, options: [{ name: "Extra shot", price_paise: 3000 }] }
  ];

  it("names each group, so options that repeat across groups stay clear", () => {
    const result = resolveChoices(cafe, [
      pick("Size", "Regular"),
      pick("Milk", "Regular"),
      pick("Extras", "Extra shot")
    ]);
    expect(result?.summary).toBe("Size: Regular · Milk: Regular · Extras: Extra shot");
  });

  it("leaves out groups with nothing picked", () => {
    expect(resolveChoices(cafe, [pick("Size", "Large"), pick("Milk", "Oat")])?.summary).toBe("Size: Large · Milk: Oat");
  });

  it("splits a summary back into one line per group for tickets", () => {
    expect(choiceLines("Size: Regular · Milk: Regular · Extras: Extra shot, Caramel")).toEqual([
      "Size: Regular",
      "Milk: Regular",
      "Extras: Extra shot, Caramel"
    ]);
    expect(choiceLines("")).toEqual([]);
    expect(choiceLines("Regular, Regular")).toEqual(["Regular, Regular"]);
  });

  it("never goes past what an order line can store, however many options are picked", () => {
    const long = (n: number) => `${String(n).padStart(2, "0")} ${"x".repeat(37)}`;
    const huge: ChoiceGroup[] = Array.from({ length: maxChoiceGroups }, (_, g) => ({
      name: `Group ${g} ${"g".repeat(30)}`,
      pick: "any" as const,
      required: false,
      options: Array.from({ length: maxChoiceOptions }, (_, o) => ({ name: long(o), price_paise: 100 }))
    }));
    const picks = huge.flatMap((group) => group.options.map((option) => pick(group.name, option.name)));
    const result = resolveChoices(huge, picks);
    expect(result).not.toBeNull();
    expect(Array.from(result?.summary ?? "").length).toBeLessThanOrEqual(maxChoicesLength);
    expect(result?.summary.endsWith("…")).toBe(true);
    expect(result?.extra).toBe(maxChoiceGroups * maxChoiceOptions * 100);
    const priced = priceCart(
      [{ itemId: "big", quantity: 1, choices: picks }],
      [{ id: "big", name: "Big", veg: true, price_paise: 100, available: true, choices: huge }],
      0
    );
    expect(priced.changed).toEqual([]);
    expect(Array.from(priced.lines[0]?.choices ?? "").length).toBeLessThanOrEqual(maxChoicesLength);
  });

  it("fitText keeps short text, and cuts long text at a whole character", () => {
    expect(fitText("Size: Large", 300)).toBe("Size: Large");
    expect(fitText("abcdef", 6)).toBe("abcdef");
    expect(fitText("abcdefg", 6)).toBe("abcde…");
    const cut = fitText(`${"a".repeat(3)}👨‍👩‍👧`, 5);
    expect(cut).toBe("aaa…");
    expect(Array.from(cut).length).toBeLessThanOrEqual(5);
  });

  it("heads the board's last column for both served and collected orders", () => {
    expect(columnNames.served).toBe("Served or collected");
    expect(columnNames.placed).toBe(statusNames.placed);
  });
});
