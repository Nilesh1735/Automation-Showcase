"use server";

import { refresh } from "next/cache";
import { done, failed, type FormState, field, isUuid } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const roles = new Set(["owner", "admin", "agent"]);
const ownerOnly = "Only the owner can change the team.";

/** Adds a team member with a first password the owner passes on (they change it under Team and password). */
export async function addStaffAction(_: FormState, form: FormData): Promise<FormState> {
  const owner = await staffWithRole("owner");
  if (!owner) return failed(ownerOnly);
  const email = field(form, "email", 254).toLowerCase();
  const name = field(form, "name", 80);
  const role = field(form, "role", 10);
  const password = String(form.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  if (!name) return failed("Enter their name.");
  if (!roles.has(role)) return failed("Choose a role.");
  if (password.length < 10 || password.length > 200)
    return failed("Give them a first password of at least 10 characters.");
  const db = serviceClient();
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    return failed(
      error?.status === 422 ? "That email already has an account." : "The account couldn't be made. Please try again."
    );
  }
  const { error: staffError } = await db.from("staff").insert({ user_id: data.user.id, name, role });
  if (staffError) {
    await db.auth.admin.deleteUser(data.user.id);
    return failed();
  }
  await addLog("system", `${name} was added to the team as ${role}.`);
  refresh();
  return done(`Added. Give ${name} their email and first password; they can change it here after signing in.`);
}

export async function changeRoleAction(_: FormState, form: FormData): Promise<FormState> {
  const owner = await staffWithRole("owner");
  if (!owner) return failed(ownerOnly);
  const id = form.get("member");
  const role = field(form, "role", 10);
  if (!isUuid(id) || !roles.has(role)) return failed("Choose a role.");
  if (id === owner.userId && role !== "owner") return failed("Make someone else the owner first.");
  const { error } = await serviceClient().from("staff").update({ role }).eq("user_id", id);
  if (error) return failed();
  refresh();
  return done("Saved.");
}

/** Removes a team member's account. Their sent messages stay, without their name. */
export async function removeStaffAction(_: FormState, form: FormData): Promise<FormState> {
  const owner = await staffWithRole("owner");
  if (!owner) return failed(ownerOnly);
  const id = form.get("member");
  if (!isUuid(id)) return failed("That person wasn't found.");
  if (id === owner.userId) return failed("You can't remove yourself.");
  const db = serviceClient();
  const { data: member } = await db.from("staff").select("name").eq("user_id", id).maybeSingle();
  const { error } = await db.auth.admin.deleteUser(id);
  if (error) return failed();
  await addLog("system", `${member?.name ?? "A team member"} was removed from the team.`);
  refresh();
  return done("Removed. They can't sign in any more.");
}

/** The business name and how soon a chat counts as waiting too long. */
export async function saveWorkspaceAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed("Only owners and admins can change this.");
  const name = field(form, "business_name", 80);
  const minutes = Number(field(form, "reply_within_minutes", 5));
  if (!name) return failed("Enter the business name.");
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return failed("Choose 1 to 1,440 minutes.");
  const { error } = await serviceClient()
    .from("settings")
    .update({ business_name: name, reply_within_minutes: minutes })
    .eq("id", true);
  if (error) return failed();
  refresh();
  return done("Saved.");
}
