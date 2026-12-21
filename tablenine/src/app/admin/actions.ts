"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sendBillWhenPaid } from "@/lib/bill";
import { maxRoomRatePaise } from "@/lib/billing";
import {
  cleanText,
  isHexColor,
  orderStatuses,
  parseChoicesText,
  parseImageUrl,
  parseRupees,
  placeName
} from "@/lib/core";
import { staffMessage } from "@/lib/db-message";
import { supabaseUrl } from "@/lib/env";
import { limitMessage } from "@/lib/messages";
import { hasAWayToPay, parseUpiSettings } from "@/lib/payment-settings";
import { deskPaidVias } from "@/lib/payments";
import { requestIp, takeVisitorHit } from "@/lib/ratelimit";
import { staffRoles } from "@/lib/roles";
import { requireFrontDesk, requireManager, requireOwner, requireStaff } from "@/lib/staff";
import { readStaffSession } from "@/lib/staff-session";
import { passwordCheckClient, serviceClient, staffClient } from "@/lib/supabase/server";
import { turnstileRefusal } from "@/lib/turnstile";
import { defaultVenueRadius, isLatitude, isLongitude, venueRadius } from "@/lib/venue";

// Staff actions. Each one checks who is signed in, and runs as that person so the database's policies apply too.

export type FormState = { error: string; done?: string };

function failed(message = "That didn't save. Please try again."): FormState {
  return { error: message };
}

/** The position after the highest one in a list, so a new dish, section or table goes to the end. */
function afterLast(result: { data: { position: number }[] | null }) {
  return (result.data?.[0]?.position ?? 0) + 1;
}

/* Sign-in -------------------------------------------------------------------------------------------------------- */

/** An email address can't be longer than this; anything longer is refused before any other work. */
const maxEmailLength = 254;
const maxPasswordLength = 200;

export async function signInAction(_state: FormState, form: FormData): Promise<FormState> {
  const rawEmail = form.get("email");
  const rawPassword = form.get("password");
  if (typeof rawEmail !== "string" || typeof rawPassword !== "string" || !rawEmail || !rawPassword)
    return failed("Enter your email and password.");
  if (rawEmail.length > maxEmailLength) return failed("Enter a valid email address.");
  if (rawPassword.length > maxPasswordLength) return failed("That email and password don't match.");
  const email = cleanText(rawEmail, maxEmailLength).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failed("Enter a valid email address.");
  const human = await turnstileRefusal(form.get("cf-turnstile-response"), "sign_in", await requestIp(), false);
  if (human) return failed(human);
  const pass = await takeVisitorHit("sign_in");
  if (!pass.ok) return failed(limitMessage("sign_in", pass.scope, pass.retryAfterSeconds));
  const supabase = await staffClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: rawPassword });
  if (error?.status === 429) return failed("Sign-in is busy. Please try again in a few minutes.");
  if (error) {
    // Wrong details come back as a 400. Anything else (Supabase down, a wrong key, no connection) isn't the
    // person's fault, so say so and log the reason, never the email or password.
    if (error.status === 400 || error.code === "invalid_credentials")
      return failed("That email and password don't match.");
    console.error(`TableNine: staff sign-in failed (status ${error.status ?? "none"}, ${error.code ?? error.name})`);
    return failed("Sign-in isn't working right now. Please try again in a minute.");
  }
  await pass.release();
  redirect("/admin");
}

/**
 * Ends the session. Supabase Auth is told whenever the cookie holds a session (fresh or due for refresh), so a stolen
 * refresh token dies with it; a junk cookie costs no Auth call. The cookie is cleared either way.
 */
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
  redirect("/admin/login");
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

/** Cancelling an order is for owners, managers and the front desk; the kitchen only moves orders along. */
export async function setOrderStatusAction(orderId: string, status: string) {
  if (status === "cancelled") await requireFrontDesk();
  else await requireStaff();
  const input = z.object({ orderId: z.uuid(), status: z.enum(orderStatuses) }).safeParse({ orderId, status });
  if (!input.success) return failed();
  const supabase = await staffClient();
  const { error } = await supabase.from("orders").update({ status: input.data.status }).eq("id", input.data.orderId);
  return error ? failed(staffMessage(error, "That didn't save. Please try again.")) : { error: "" };
}

/**
 * `inCash` records a UPI order the guest paid in cash at the counter as a counter payment. `via` records how a
 * counter order was paid (cash, card or UPI at the counter); without it, the database records cash. Room orders are
 * never marked paid here: they are settled together at checkout.
 */
/** Taking money is for owners, managers and the front desk; the kitchen can't mark an order paid. */
export async function markPaidAction(orderId: string, inCash = false, via?: string) {
  await requireFrontDesk();
  if (!z.uuid().safeParse(orderId).success) return failed();
  const paidVia = via === undefined ? undefined : z.enum(deskPaidVias).safeParse(via);
  if (paidVia && !paidVia.success) return failed();
  const supabase = await staffClient();
  const update = supabase
    .from("orders")
    .update(
      inCash === true
        ? { payment_status: "paid", payment_method: "counter", paid_via: "cash" }
        : { payment_status: "paid", ...(paidVia?.success ? { paid_via: paidVia.data } : {}) }
    )
    .eq("id", orderId)
    .neq("payment_method", "room")
    .neq("status", "cancelled");
  const filtered =
    inCash === true
      ? update.eq("payment_method", "upi").in("payment_status", ["unpaid", "pending"])
      : update.in("payment_status", ["unpaid", "pending", "failed"]);
  const { data, error } = await (paidVia?.success && inCash !== true
    ? filtered.eq("payment_method", "counter")
    : filtered
  ).select("id");
  if (error) return failed();
  if (data && data.length > 0) sendBillWhenPaid(orderId);
  revalidatePath("/admin/billing");
  return { error: "" };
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
    : await supabase.from("menu_items").insert({
        ...values,
        position: afterLast(
          await supabase
            .from("menu_items")
            .select("position")
            .eq("category_id", categoryId)
            .order("position", { ascending: false })
            .limit(1)
        )
      });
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
    : await supabase.from("categories").insert({
        name,
        position: afterLast(
          await supabase.from("categories").select("position").order("position", { ascending: false }).limit(1)
        )
      });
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
  // "kind" is table, counter (a pickup point) or room (a hotel room); older forms send a "pickup" checkbox.
  const kind = String(form.get("kind") ?? (form.get("pickup") === "on" ? "counter" : "table"));
  if (kind !== "table" && kind !== "counter" && kind !== "room") return failed();
  const pickup = kind === "counter";
  const room = kind === "room";
  if (!label)
    return failed(
      room
        ? "Give the room its number, like 204."
        : pickup
          ? "Give the pickup point a name, like Counter."
          : "Give the table a name or number."
    );
  const supabase = await staffClient();
  const last = await supabase.from("dining_tables").select("position").order("position", { ascending: false }).limit(1);
  const { error } = await supabase.from("dining_tables").insert({ label, pickup, room, position: afterLast(last) });
  revalidatePath("/admin/tables");
  if (error?.code === "23505") return failed(`There's already a table, counter or room called ${label}.`);
  return error ? failed() : { error: "", done: `${placeName(label, pickup, room)} added.` };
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

/** The letters before each bill number, like INV in INV/26-27/00001: 1 to 4 capital letters or digits. */
function invoicePrefix(value: FormDataEntryValue | null) {
  const text = String(value ?? "")
    .trim()
    .toUpperCase()
    .slice(0, 10);
  return /^[A-Z0-9]{1,4}$/.test(text) ? text : "INV";
}

/** The venue's location and radius from the settings form: both coordinates or neither. */
function venueFrom(
  form: FormData
):
  | { ok: true; value: { venue_lat: number | null; venue_lng: number | null; venue_radius_m: number } }
  | { ok: false; error: string } {
  const latText = String(form.get("venue_lat") ?? "")
    .trim()
    .slice(0, 30);
  const lngText = String(form.get("venue_lng") ?? "")
    .trim()
    .slice(0, 30);
  const radius = venueRadius(Number(form.get("venue_radius_m") || defaultVenueRadius));
  if (!latText && !lngText) return { ok: true, value: { venue_lat: null, venue_lng: null, venue_radius_m: radius } };
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!latText || !lngText || !isLatitude(lat) || !isLongitude(lng))
    return { ok: false, error: "Use this device's location again, or clear both location fields." };
  return { ok: true, value: { venue_lat: lat, venue_lng: lng, venue_radius_m: radius } };
}

export async function saveSettingsAction(_state: FormState, form: FormData): Promise<FormState> {
  await requireManager();
  const color = String(form.get("brand_color") ?? "");
  const tax = Number(form.get("tax_percent"));
  const discount = Number(form.get("welcome_discount_percent"));
  const logo = logoSchema.safeParse(String(form.get("logo_url") ?? "").trim());
  if (!logo.success) return failed("Use a logo link that starts with https://, or leave it empty.");
  const review = logoSchema.safeParse(String(form.get("review_url") ?? "").trim());
  if (!review.success) return failed("Use a review link that starts with https://, or leave it empty.");
  const roomRate = parseRupees(String(form.get("room_rate") ?? "").slice(0, 20));
  if (roomRate === null || roomRate > maxRoomRatePaise)
    return failed("Enter the room price per night in rupees, from 0 to 1,00,000.");
  const roomTax = Number(form.get("room_tax_percent"));
  const upi = parseUpiSettings({
    pay_upi: form.get("pay_upi") === "on",
    upi_id: String(form.get("upi_id") ?? "").slice(0, 200),
    upi_name: cleanText(form.get("upi_name"), 60),
    gstin: String(form.get("gstin") ?? "").slice(0, 40)
  });
  if (!upi.ok) return failed(upi.error);
  const venue = venueFrom(form);
  if (!venue.ok) return failed(venue.error);
  const values = {
    restaurant_name: cleanText(form.get("restaurant_name"), 80),
    tagline: cleanText(form.get("tagline"), 140),
    address: cleanText(form.get("address"), 200),
    brand_color: isHexColor(color) ? color : "#D51520",
    accepting_orders: form.get("accepting_orders") === "on",
    accepting_room_orders: form.get("accepting_room_orders") === "on",
    pay_at_counter: form.get("pay_at_counter") === "on",
    pay_online: form.get("pay_online") === "on",
    tax_percent: Number.isFinite(tax) ? Math.min(50, Math.max(0, Math.round(tax * 100) / 100)) : 0,
    tax_label: cleanText(form.get("tax_label"), 20) || "GST",
    welcome_offer_enabled: form.get("welcome_offer_enabled") === "on",
    welcome_offer: cleanText(form.get("welcome_offer"), 120) || "10% off your first order",
    welcome_discount_percent: Number.isFinite(discount) ? Math.min(50, Math.max(0, Math.round(discount))) : 0,
    logo_url: logo.data || null,
    pay_at_checkout: form.get("pay_at_checkout") === "on",
    invoice_prefix: invoicePrefix(form.get("invoice_prefix")),
    review_url: review.data,
    room_rate_paise: roomRate,
    room_tax_percent: Number.isFinite(roomTax) ? Math.min(50, Math.max(0, Math.round(roomTax * 100) / 100)) : 0,
    ...upi.value,
    ...venue.value
  };
  if (!values.restaurant_name) return failed("Enter the name guests know you by.");
  if (!hasAWayToPay(values)) return failed("Keep at least one way to pay switched on.");
  const supabase = await staffClient();
  // The drawn areas are only ever removed here, never changed, so a save without the box ticked leaves it alone.
  const removeArea = form.get("venue_area_remove") === "on";
  let { error } = await supabase
    .from("settings")
    .update(removeArea ? { ...values, venue_areas: null } : values)
    .eq("id", true);
  if (removeArea && error?.code === "42703") {
    // A database without the drawn areas yet: save everything else.
    ({ error } = await supabase.from("settings").update(values).eq("id", true));
  }
  if (error?.code === "42703") {
    // Nor the venue location.
    const { venue_lat: _lat, venue_lng: _lng, venue_radius_m: _radius, ...beforeVenue } = values;
    ({ error } = await supabase.from("settings").update(beforeVenue).eq("id", true));
    if (error?.code === "42703") {
      // Nor the room pause.
      const { accepting_room_orders: _rooms, ...rest } = beforeVenue;
      ({ error } = await supabase.from("settings").update(rest).eq("id", true));
    }
  }
  revalidatePath("/admin", "layout");
  return error ? failed() : { error: "", done: "Settings saved." };
}

/** Pausing orders is one tap from the kitchen screen: the restaurant (tables and counters) and rooms apart. */
export async function setAcceptingOrdersAction(accepting: boolean, area: "restaurant" | "rooms" = "restaurant") {
  await requireManager();
  const supabase = await staffClient();
  const column = area === "rooms" ? "accepting_room_orders" : "accepting_orders";
  const { error } = await supabase
    .from("settings")
    .update({ [column]: accepting === true })
    .eq("id", true);
  revalidatePath("/admin", "layout");
  return error ? failed() : { error: "" };
}

/* Team (owner only) ---------------------------------------------------------------------------------------------- */

const roleSchema = z.enum(staffRoles);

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
