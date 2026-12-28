import { expect, it } from "vitest";
import { wanted } from "../scripts/set-keys.mjs";

const nothing = { console: [], syncnine: [] };
const everything = { console: ["STUDIO_KEY"], syncnine: ["STUDIO_KEY", "SYNCNINE_ENCRYPTION_KEY", "CRON_SECRET"] };

it("makes every key the first time, the Studio's the same in both apps", () => {
  const keys = wanted({ saved: "", live: nothing });
  expect(Object.keys(keys.syncnine).sort()).toEqual(["CRON_SECRET", "STUDIO_KEY", "SYNCNINE_ENCRYPTION_KEY"]);
  expect(keys.console).toEqual({ STUDIO_KEY: keys.syncnine.STUDIO_KEY });
  expect(keys.console.STUDIO_KEY).toMatch(/^[0-9a-f]{64}$/);
  expect(Buffer.from(keys.syncnine.SYNCNINE_ENCRYPTION_KEY ?? "", "base64")).toHaveLength(32);
});

it("never replaces the key that opens clients' Meta tokens, even when asked for a new Studio key", () => {
  const saved = "kept-on-this-computer-0000000000000000";
  expect(wanted({ saved, live: everything })).toEqual({
    syncnine: { STUDIO_KEY: saved },
    console: { STUDIO_KEY: saved }
  });
  const again = wanted({ saved, live: everything, again: true });
  expect(Object.keys(again.syncnine)).toEqual(["STUDIO_KEY"]);
  expect(again.syncnine.STUDIO_KEY).not.toBe(saved);
});

it("stops when the live key isn't on this computer, instead of signing everyone out", () => {
  expect(() => wanted({ saved: "", live: everything })).toThrow("--new");
});
