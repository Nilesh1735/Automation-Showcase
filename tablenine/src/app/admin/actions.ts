"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  cleanText,
  isHexColor,
  orderStatuses,
  parseChoicesText,
  parseImageUrl,
  parseRupees,
  placeName
} from "@/lib/core";
import { siteUrl } from "@/lib/env";
import { isFreshReset } from "@/lib/passwordReset";
import { requireManager, requireOwner, requireStaff } from "@/lib/staff";
import { passwordCheckClient, serviceClient, staffClient } from "@/lib/supabase/server";
import { limitMessage } from "@/lib/messages";
import { takeVisitorHit } from "@/lib/ratelimit";

// Staff actions. Each one checks who is signed in, and runs as that person so the database's policies apply too.

export type FormState = { error: string; done?: string };

function failed(message = "That didn't save. Please try again."): FormState {
  return { error: message };
}

/* Sign-in -------------------------------------------------------------------------------------------------------- */

export async function signInAction(_state: FormState, form: FormData): Promise<FormState> {
  const email = cleanText(form.get("email"), 200).toLowerCase();
  const password = String(form.get("password") ?? "").slice(0, 200);
  if (!email || !password) return failed("Enter your email and password.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  const pass = await takeVisitorHit("sign_in");
  if (!pass.ok) return failed(limitMessage("sign_in", pass.scope, pass.retryAfterSeconds));
  const supabase = await staffClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Wrong details come back as a 400. Anything else (Supabase down, a wrong key, no connection) isn't the
    // person's fault, so say so and log the reason, never the email or password.
    if (error.status === 400 || error.code === "invalid_credentials")
      return failed("That email and password don't match.");
    console.error(`TableNine: staff sign-in failed (status ${error.status ?? "none"}, ${error.code ?? error.name})`);
    return failed("Sign-in isn't working right now. Please try again in a minute.");
  }
  await pass.release();
  redirect("/admin/orders");
}

export async function signOutAction() {
  const supabase = await staffClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

/**
 * Emails a password reset link to the address typed. It answers the same whether or not that address has an account,
 * so the page can't be used to find out who works here. Counted with sign-in tries, per network.
 */
export async function forgotPasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  const email = cleanText(form.get("email"), 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  const pass = await takeVisitorHit("sign_in");
  if (!pass.ok) return failed(limitMessage("sign_in", pass.scope, pass.retryAfterSeconds));
  const supabase = await staffClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/admin/reset/link` });
  if (error) {
    console.error(
      `TableNine: password reset email failed (status ${error.status ?? "none"}, ${error.code ?? error.name})`
    );
    if (error.status === 429) return failed("Too many reset emails were sent just now. Please try again in an hour.");
    return failed("We couldn't send the email. Please try again in a few minutes.");
  }
  return {
    error: "",
    done: "If that email is on the staff list, a reset link is on its way. Open it on this phone or computer."
  };
}

/** Sets a new password without the current one, only in a session that a reset link opened in the last hour. */
export async function setNewPasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const password = String(form.get("password") ?? "");
  const repeat = String(form.get("repeat") ?? "");
  if (password.length < 10) return failed("Use at least 10 characters.");
  if (password.length > 200) return failed("Use at most 200 characters.");
  if (password !== repeat) return failed("The two passwords don't match.");
  const supabase = await staffClient();
  const { data } = await supabase.auth.getClaims();
  if (!isFreshReset(data?.claims?.amr, Math.floor(Date.now() / 1000)))
    return failed("This reset link has expired. Ask for a new one from the sign-in page.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error(
      `TableNine: setting a new password failed (status ${error.status ?? "none"}, ${error.code ?? error.name})`
    );
    return failed(
      error.code === "same_password"
        ? "That's the password you already have. Choose a new one."
        : "That password wasn't accepted. Try a longer one."
    );
  }
  redirect("/admin/orders");
}

/** Needs the current password, checked with a throwaway sign-in whose session is ended straight away. */
export async function changePasswordAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const current = String(form.get("current") ?? "").slice(0, 200);
  const password = String(form.get("password") ?? "");
  const repeat = String(form.get("repeat") ?? "");
  if (!current) return failed("Enter your current password.");
  if (password.length < 10) return failed("Use at least 10 characters.");
  if (password !== repeat) return failed("The two passwords don't match.");
  if (!staff.email) return failed();
  const check = passwordCheckClient();
  const { error: currentError } = await check.auth.signInWithPassword({ email: staff.email, password: current });
  if (currentError) return failed("Your current password isn't right.");
  await check.auth.signOut({ scope: "local" });
  const supabase = await staffClient();
  const { error } = await supabase.auth.updateUser({ password, current_password: current });
  return error ? failed("That password wasn't accepted. Try a longer one.") : { error: "", done: "Password changed." };
}

/* Orders --------------------------------------------------------------------------------------------------------- */

export async function setOrderStatusAction(orderId: string, status: string) {
  await requireStaff();
  const input = z.object({ orderId: z.uuid(), status: z.enum(orderStatuses) }).safeParse({ orderId, status });
  if (!input.success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase.from("orders").update({ status: input.data.status }).eq("id", input.data.orderId);
  return error ? failed() : { error: "" };
}

export async function markPaidAction(orderId: string) {
  await requireStaff();
  if (!z.uuid().safeParse(orderId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase
    .from("orders")
    .update({ payment_status: "paid" })
    .eq("id", orderId)
    .in("payment_status", ["unpaid", "pending", "failed"]);
  return error ? failed() : { error: "" };
}

/* Menu ----------------------------------------------------------------------------------------------------------- */

export async function setAvailableAction(itemId: string, available: boolean) {
  await requireStaff();
  if (!z.uuid().safeParse(itemId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase
    .from("menu_items")
    .update({ available: Boolean(available) })
    .eq("id", itemId);
  revalidatePath("/admin/menu");
  return error ? failed() : { error: "" };
}

export async function saveItemAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireManager();
  const id = String(form.get("id") ?? "");
  const name = cleanText(form.get("name"), 80);
  const description = cleanText(form.get("description"), 240);
  const categoryId = String(form.get("category_id") ?? "");
  const price = parseRupees(String(form.get("price") ?? ""));
  const veg = form.get("veg") === "veg";
  const image = parseImageUrl(form.get("image_url"));
  const choices = parseChoicesText(String(form.get("choices") ?? "").slice(0, 2500));
  if (!name) return failed("Give the item a name.");
  if (price === null) return failed("Enter a price in rupees, like 250 or 249.50.");
  if (!z.uuid().safeParse(categoryId).success) return failed("Choose a section.");
  if (!image.ok) return failed("Use a picture link that starts with https://, or leave it empty.");
  if (!choices.ok) return failed(choices.error);
  const values = {
    name,
    description,
    category_id: categoryId,
    price_paise: price,
    veg,
    image_url: image.value,
    choices: choices.value
  };
  const supabase = await staffClient();
  const { error } = id
    ? await supabase.from("menu_items").update(values).eq("id", id)
    : await supabase.from("menu_items").insert({ ...values, position: Date.now() % 1_000_000 });
  revalidatePath("/admin/menu");
  return error ? failed() : { error: "", done: id ? "Saved." : `${name} added.` };
}

export async function deleteItemAction(itemId: string) {
  await requireManager();
  if (!z.uuid().safeParse(itemId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase.from("menu_items").delete().eq("id", itemId);
  revalidatePath("/admin/menu");
  return error ? failed() : { error: "" };
}

export async function saveCategoryAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireManager();
  const id = String(form.get("id") ?? "");
  const name = cleanText(form.get("name"), 60);
  if (!name) return failed("Give the section a name.");
  const supabase = await staffClient();
  const { error } = id
    ? await supabase.from("categories").update({ name }).eq("id", id)
    : await supabase.from("categories").insert({ name, position: Date.now() % 1_000_000 });
  revalidatePath("/admin/menu");
  return error ? failed() : { error: "", done: id ? "Saved." : `${name} added.` };
}

export async function deleteCategoryAction(categoryId: string) {
  await requireManager();
  if (!z.uuid().safeParse(categoryId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase.from("categories").delete().eq("id", categoryId);
  revalidatePath("/admin/menu");
  return error ? failed("Move or delete this section's items first.") : { error: "" };
}

/* Tables --------------------------------------------------------------------------------------------------------- */

export async function addTableAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireManager();
  const label = cleanText(form.get("label"), 30);
  const pickup = form.get("pickup") === "on";
  if (!label)
    return failed(pickup ? "Give the pickup point a name, like Counter." : "Give the table a name or number.");
  const supabase = await staffClient();
  const { error } = await supabase.from("dining_tables").insert({ label, pickup, position: Date.now() % 1_000_000 });
  revalidatePath("/admin/tables");
  if (error?.code === "23505") return failed(`There's already a table or counter called ${label}.`);
  return error ? failed() : { error: "", done: `${placeName(label, pickup)} added.` };
}

export async function setTableActiveAction(tableId: string, active: boolean) {
  await requireManager();
  if (!z.uuid().safeParse(tableId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase
    .from("dining_tables")
    .update({ active: Boolean(active) })
    .eq("id", tableId);
  revalidatePath("/admin/tables");
  return error ? failed() : { error: "" };
}

/** A new QR code for a table, for when a printed code was copied or lost. The old code stops working. */
export async function newTableCodeAction(tableId: string) {
  await requireManager();
  if (!z.uuid().safeParse(tableId).success) return failed();
  const code = [...crypto.getRandomValues(new Uint8Array(12))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const supabase = await staffClient();
  const { error } = await supabase.from("dining_tables").update({ code }).eq("id", tableId);
  revalidatePath("/admin/tables");
  return error ? failed() : { error: "" };
}

/* Guests and offers ---------------------------------------------------------------------------------------------- */

export async function stopOffersAction(guestId: string) {
  await requireManager();
  if (!z.uuid().safeParse(guestId).success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase
    .from("guests")
    .update({ marketing_opt_in: false, opt_out_at: new Date().toISOString() })
    .eq("id", guestId);
  revalidatePath("/admin/guests");
  return error ? failed() : { error: "" };
}

export async function recordOfferAction(_state: FormState, form: FormData): Promise<FormState> {
  const staff = await requireManager();
  const message = cleanText(form.get("message"), 500);
  if (!message) return failed("Write the offer first.");
  const supabase = await staffClient();
  const { count } = await supabase
    .from("guests")
    .select("id", { count: "exact", head: true })
    .eq("marketing_opt_in", true);
  if (!count) return failed("No guests have said yes to offers yet.");
  const { error } = await supabase
    .from("offer_campaigns")
    .insert({ message, recipients: count, created_by: staff.userId });
  revalidatePath("/admin/guests");
  return error
    ? failed()
    : { error: "", done: `Saved for ${count} ${count === 1 ? "guest" : "guests"}. Download the list to send it.` };
}

/* Settings ------------------------------------------------------------------------------------------------------- */

const logoSchema = z.union([
  z.literal(""),
  z
    .url({ protocol: /^https$/, hostname: z.regexes.domain })
    .max(500)
    .regex(/^https:\/\/[^\s"'<>]+$/)
]);

export async function saveSettingsAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireManager();
  const color = String(form.get("brand_color") ?? "");
  const tax = Number(form.get("tax_percent"));
  const discount = Number(form.get("welcome_discount_percent"));
  const logo = logoSchema.safeParse(String(form.get("logo_url") ?? "").trim());
  if (!logo.success) return failed("Use a logo link that starts with https://, or leave it empty.");
  const values = {
    restaurant_name: cleanText(form.get("restaurant_name"), 80),
    tagline: cleanText(form.get("tagline"), 140),
    address: cleanText(form.get("address"), 200),
    brand_color: isHexColor(color) ? color : "#D51520",
    accepting_orders: form.get("accepting_orders") === "on",
    pay_at_counter: form.get("pay_at_counter") === "on",
    pay_online: form.get("pay_online") === "on",
    tax_percent: Number.isFinite(tax) ? Math.min(50, Math.max(0, Math.round(tax * 100) / 100)) : 0,
    tax_label: cleanText(form.get("tax_label"), 20) || "GST",
    welcome_offer_enabled: form.get("welcome_offer_enabled") === "on",
    welcome_offer: cleanText(form.get("welcome_offer"), 120) || "10% off your first order",
    welcome_discount_percent: Number.isFinite(discount) ? Math.min(50, Math.max(0, Math.round(discount))) : 0,
    logo_url: logo.data || null
  };
  if (!values.restaurant_name) return failed("Enter the name guests know you by.");
  if (!values.pay_at_counter && !values.pay_online) return failed("Keep at least one way to pay switched on.");
  const supabase = await staffClient();
  const { error } = await supabase.from("settings").update(values).eq("id", true);
  revalidatePath("/admin", "layout");
  return error ? failed() : { error: "", done: "Settings saved." };
}

/** Pausing orders is one tap from the kitchen screen. */
export async function setAcceptingOrdersAction(accepting: boolean) {
  await requireManager();
  const supabase = await staffClient();
  const { error } = await supabase
    .from("settings")
    .update({ accepting_orders: Boolean(accepting) })
    .eq("id", true);
  revalidatePath("/admin", "layout");
  return error ? failed() : { error: "" };
}

/* Team (owner only) ---------------------------------------------------------------------------------------------- */

const roleSchema = z.enum(["owner", "manager", "kitchen"]);

/**
 * Adds a staff member with a temporary password that the owner types and passes on. They should change it from
 * their Account page. Uses the secret key, because creating a sign-in is an admin task in Supabase.
 */
export async function addStaffAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const email = cleanText(form.get("email"), 200).toLowerCase();
  const name = cleanText(form.get("name"), 80);
  const role = roleSchema.safeParse(form.get("role"));
  const password = String(form.get("password") ?? "");
  if (!z.email().safeParse(email).success) return failed("Enter a valid email.");
  if (!name) return failed("Enter their name.");
  if (!role.success) return failed("Choose a role.");
  if (password.length < 10) return failed("The temporary password needs at least 10 characters.");
  const admin = serviceClient();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user)
    return failed(
      error?.message.includes("already") ? "That email already has a sign-in." : "Couldn't add them. Please try again."
    );
  const { error: staffError } = await admin.from("staff").insert({ user_id: data.user.id, name, role: role.data });
  if (staffError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return failed();
  }
  revalidatePath("/admin/team");
  return { error: "", done: `${name} added. Share the temporary password with them in person.` };
}

export async function setStaffRoleAction(userId: string, role: string) {
  const owner = await requireOwner();
  const input = z.object({ userId: z.uuid(), role: roleSchema }).safeParse({ userId, role });
  if (!input.success || input.data.userId === owner.userId) return failed("You can't change your own role.");
  const supabase = await staffClient();
  const { error } = await supabase.from("staff").update({ role: input.data.role }).eq("user_id", input.data.userId);
  revalidatePath("/admin/team");
  return error ? failed() : { error: "" };
}

export async function removeStaffAction(userId: string) {
  const owner = await requireOwner();
  if (!z.uuid().safeParse(userId).success || userId === owner.userId) return failed("You can't remove yourself.");
  const { error } = await serviceClient().auth.admin.deleteUser(userId);
  revalidatePath("/admin/team");
  return error ? failed() : { error: "" };
}
