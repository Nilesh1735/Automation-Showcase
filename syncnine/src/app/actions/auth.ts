"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseUrl } from "@/lib/env";
import { done, type FormState, failed, field } from "@/lib/forms";
import { limitMessage } from "@/lib/limiter";
import { logProblem } from "@/lib/problem";
import { requireStaff, takeSignInHit } from "@/lib/staff";
import { readStaffSession } from "@/lib/staff-session";
import { passwordCheckClient, staffClient } from "@/lib/supabase/server";

export async function signInAction(_state: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email", 254).toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return failed("Enter your email and password.");
  if (password.length > 200) return failed("That email and password don't match.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  const pass = await takeSignInHit();
  if (!pass.ok) return failed(limitMessage(pass));
  const supabase = await staffClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.status === 429) return failed("Sign-in is busy. Please try again in a few minutes.");
  if (error) {
    if (error.status === 400 || error.code === "invalid_credentials")
      return failed("That email and password don't match.");
    logProblem("sign-in failed", { status: error.status, code: error.code ?? error.name });
    return failed("Sign-in isn't working right now. Please try again in a minute.");
  }
  await pass.release();
  redirect("/whatsapp/chat");
}

/** Ends the session with Supabase Auth when there is one, and clears the cookie either way. */
export async function signOutAction() {
  const supabase = await staffClient();
  const store = await cookies();
  const session = readStaffSession(store.getAll(), supabaseUrl());
  if (session.state === "fresh" || session.state === "stale") {
    try {
      await supabase.auth.signOut();
    } catch {}
  }
  for (const name of session.cookies) store.delete(name);
  redirect("/login");
}

/** Needs the current password, checked with a throwaway sign-in whose session is ended straight away. */
export async function changePasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const current = String(form.get("current") ?? "").slice(0, 200);
  const password = String(form.get("password") ?? "");
  const repeat = String(form.get("repeat") ?? "");
  if (!current) return failed("Enter your current password.");
  if (password.length < 10) return failed("Use at least 10 characters.");
  if (password.length > 200) return failed("Use at most 200 characters.");
  if (password !== repeat) return failed("The two passwords don't match.");
  if (!staff.email) return failed();
  const pass = await takeSignInHit();
  if (!pass.ok) return failed(limitMessage(pass));
  const check = passwordCheckClient();
  const { error: currentError } = await check.auth.signInWithPassword({ email: staff.email, password: current });
  if (currentError) return failed("Your current password isn't right.");
  await pass.release();
  await check.auth.signOut({ scope: "local" });
  const supabase = await staffClient();
  const { error } = await supabase.auth.updateUser({ password, current_password: current });
  return error ? failed("That password wasn't accepted. Try a longer one.") : done("Password changed.");
}
