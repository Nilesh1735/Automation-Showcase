"use server";

import { redirect } from "next/navigation";
import { directoryClient, serviceClient, workspaceClient } from "@/lib/db/server";
import { done, type FormState, failed, field } from "@/lib/forms";
import { limitMessage } from "@/lib/limiter";
import { logProblem } from "@/lib/problem";
import { forgetSession, newSession, passwordProblem, readPasswordLink } from "@/lib/sign-in";
import { requireStaff, takeSignInHit } from "@/lib/staff";
import { currentSession } from "@/lib/workspace";

const home = "/whatsapp/chat";
const wrong = "That email and password don't match.";
const notNow = "Sign-in isn't working right now. Please try again in a minute.";

export async function signInAction(_state: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email", 254).toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return failed("Enter your email and password.");
  if (password.length > 200) return failed(wrong);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  const pass = await takeSignInHit();
  if (!pass.ok) return failed(limitMessage(pass));
  const { data: workspace, error: directoryError } = await directoryClient().rpc("find_login", { email });
  if (directoryError) {
    logProblem("sign-in failed", { step: "directory", code: directoryError.code });
    return failed(notNow);
  }
  if (!workspace) return failed(wrong);
  const session = await newSession(workspace);
  const { data, error } = await workspaceClient(workspace).rpc("sign_in", { email, password, session: session.id });
  if (error) {
    logProblem("sign-in failed", { step: "workspace", code: error.code });
    return failed(notNow);
  }
  if (!data) return failed(wrong);
  await pass.release();
  await session.keep();
  redirect(home);
}

/** Ends the session in the database, and clears the cookie either way. */
export async function signOutAction() {
  const session = await currentSession();
  if (session) await workspaceClient(session.database).rpc("sign_out", { session: session.id });
  await forgetSession();
  redirect("/login");
}

/** Needs the current password. Ends the person's sessions on other devices. */
export async function changePasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const current = String(form.get("current") ?? "").slice(0, 200);
  const password = String(form.get("password") ?? "");
  if (!current) return failed("Enter your current password.");
  const problem = passwordProblem(password, String(form.get("repeat") ?? ""));
  if (problem) return failed(problem);
  const pass = await takeSignInHit();
  if (!pass.ok) return failed(limitMessage(pass));
  const { data, error } = await serviceClient().rpc("change_password", {
    user_id: staff.userId,
    current,
    password,
    session: (await currentSession())?.id
  });
  if (error) return failed();
  if (!data) return failed("Your current password isn't right.");
  await pass.release();
  return done("Password changed. Other devices have to sign in again.");
}

/** Choosing a password from a one-time link: a new business's owner, or someone who forgot theirs. */
export async function choosePasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password, String(form.get("repeat") ?? ""));
  if (problem) return failed(problem);
  const link = await readPasswordLink(field(form, "key", 200));
  const ended = "This link has ended or was already used. Ask for a new one.";
  if (!link) return failed(ended);
  const pass = await takeSignInHit();
  if (!pass.ok) return failed(limitMessage(pass));
  const session = await newSession(link.database);
  const { data, error } = await workspaceClient(link.database).rpc("spend_link", {
    link: link.id,
    password,
    session: session.id
  });
  if (error) return failed(notNow);
  if (!data) return failed(ended);
  await pass.release();
  await session.keep();
  redirect(home);
}
