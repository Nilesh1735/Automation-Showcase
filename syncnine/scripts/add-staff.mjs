import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });

const ask = (question) => new Promise((resolve) => rl.question(question, (answer) => resolve(answer.trim())));

/** Reads a line without echoing it. Stray line breaks left from the previous answer are ignored. */
function askHidden(question) {
  rl.close();
  process.stdout.write(question);
  const stdin = process.stdin;
  return new Promise((resolve, reject) => {
    let typed = "";
    const finish = (error) => {
      stdin.off("data", onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(typed);
    };
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\u0003") return finish(new Error("Cancelled."));
        if (ch === "\r" || ch === "\n") {
          if (typed) return finish();
          continue;
        }
        if (ch === "\u007f" || ch === "\b") typed = typed.slice(0, -1);
        else typed += ch;
      }
    };
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

const roles = ["owner", "admin", "agent"];

try {
  const email = (await ask("Email: ")).toLowerCase();
  const name = await ask("Name: ");
  const roleInput = (await ask("Role (owner, admin, agent) [owner]: ")).toLowerCase();
  const role = roleInput || "owner";
  const password = await askHidden("Password (at least 10 characters, hidden): ");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That email doesn't look right.");
  if (!name || name.length > 80) throw new Error("Name must be 1 to 80 characters.");
  if (!roles.includes(role)) throw new Error(`Role must be one of: ${roles.join(", ")}.`);
  if (password.length < 10) throw new Error("Password must be at least 10 characters.");

  const supabase = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  if (error || !data.user) throw new Error(`Could not create the user: ${error?.message ?? "no user returned"}`);

  const { error: staffError } = await supabase.from("staff").insert({ user_id: data.user.id, name, role });
  if (staffError) {
    await supabase.auth.admin.deleteUser(data.user.id);
    throw new Error(`Could not add the staff row, the user was removed: ${staffError.message}`);
  }
  process.stdout.write(`Created ${role} account for ${email}.\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Something went wrong.");
  process.exitCode = 1;
} finally {
  rl.close();
  process.stdin.pause();
}
