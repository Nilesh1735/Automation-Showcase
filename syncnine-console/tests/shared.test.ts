import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Code both apps run. A fix in one belongs in the other. */
const shared = [
  "scripts/backup.mjs",
  "scripts/check-queries.mjs",
  "scripts/deploy.mjs",
  "src/cloudflare.d.ts",
  "src/lib/answered.ts",
  "src/lib/crypto.ts",
  "src/lib/session.ts",
  ...["accounts", "client", "database", "engine", "limits", "local", "object", "password", "shared", "studio"].map(
    (name) => `src/lib/db/${name}.ts`
  )
];

it.each(shared)("%s is the same in SyncNine and the Console", (file) => {
  const read = (app: string) => readFileSync(new URL(`../../${app}/${file}`, import.meta.url), "utf8");
  expect(read("syncnine-console")).toBe(read("syncnine"));
});
