// Makes a one-time link for choosing a Console password: for the first owner, someone new on the team, or someone who
// forgot theirs. Needs SITE_URL and STUDIO_KEY in .env.studio.
//   npm run sign-in-link                                    asks who it's for
//   npm run sign-in-link -- <email> ["<name>" [owner|admin]]  the name only for someone who isn't on the team yet
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { studio } from "./backup.mjs";

if (existsSync(".env.studio")) process.loadEnvFile(".env.studio");
const site = (process.env.SITE_URL ?? "").replace(/\/$/, "");
const key = process.env.STUDIO_KEY ?? "";
const lines = createInterface({ input: process.stdin, output: process.stdout });

try {
  if (!site || key.length < 32) throw new Error("Set SITE_URL and STUDIO_KEY in .env.studio first.");
  const asks = process.argv.length < 3;
  const answer = async (at, question) => (asks ? await lines.question(question) : (process.argv[at] ?? "")).trim();
  const email = await answer(2, "Email they sign in with: ");
  const name = await answer(3, "Their name (leave empty if they are on the team already): ");
  const wanted = name ? (await answer(4, "Role, owner or admin [owner]: ")).toLowerCase() : "";
  const { link } = await studio(site, key)({ do: "sign-in link", email, name, role: wanted || "owner" });
  process.stdout.write(`\nOpen this to choose a password. It works once, for two days:\n${link}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Something went wrong.");
  process.exitCode = 1;
} finally {
  lines.close();
}
