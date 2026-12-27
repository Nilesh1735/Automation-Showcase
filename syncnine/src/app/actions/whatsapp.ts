"use server";

import { refresh } from "next/cache";
import {
  type CheckResult,
  disconnect,
  getConnection,
  metaApp,
  saveConnection,
  whatsappAccount
} from "@/lib/connections";
import { isValidHours, normalizePhone, type OpeningDay, timeZones, weekDays } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { listTemplates, phoneNumberInfo, subscribeApp, subscribedApps } from "@/lib/meta/whatsapp";
import { getSettings } from "@/lib/settings";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const numericId = /^\d{5,25}$/;
const adminsOnly = "Only owners and admins can change this.";

/** Saves the WhatsApp ids and token, after checking them with Meta, then subscribes the app to the account. */
export async function saveWhatsAppAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const phoneNumberId = field(form, "phone_number_id", 30);
  const wabaId = field(form, "waba_id", 30);
  const typed = field(form, "access_token", 1000);
  if (!numericId.test(phoneNumberId))
    return failed("Copy the Phone Number ID from WhatsApp, API Setup in the Meta app.");
  if (!numericId.test(wabaId)) return failed("Copy the WhatsApp Business Account ID from the same page.");
  if (typed && !/^[A-Za-z0-9_-]{20,1000}$/.test(typed)) return failed("That token doesn't look right. Copy it again.");
  const current = await getConnection("whatsapp");
  const token = typed || current.secrets.accessToken;
  if (!token) return failed("Paste the access token.");
  const info = await phoneNumberInfo({ phoneNumberId, token });
  if (!info.ok) return failed(`Meta didn't accept these details: ${explainGraphError(info.error)}`);
  const account = { phoneNumberId, wabaId, token };
  const subscribed = await subscribeApp(account);
  try {
    await saveConnection("whatsapp", {
      connected: true,
      details: {
        ...current.details,
        phoneNumberId,
        wabaId,
        displayPhone: info.data.display_phone_number ?? "",
        verifiedName: info.data.verified_name ?? "",
        quality: info.data.quality_rating ?? "",
        subscribed: subscribed.ok
      },
      secrets: typed ? { accessToken: typed } : undefined
    });
  } catch {
    return failed();
  }
  await addLog("connect", `WhatsApp connected for ${info.data.verified_name ?? "the number"}.`, {
    channel: "whatsapp"
  });
  refresh();
  if (!subscribed.ok) {
    return failed(
      `Saved, but the app couldn't subscribe to the account's updates: ${explainGraphError(subscribed.error)}`
    );
  }
  return done(`Connected to ${info.data.display_phone_number ?? "the number"}.`);
}

export async function disconnectWhatsAppAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  await disconnect("whatsapp");
  await addLog("connect", "WhatsApp was disconnected.", { channel: "whatsapp" });
  refresh();
  return done("Disconnected. The token was removed.");
}

/** Checks the token, the number, the webhook subscription and templates, and keeps the results. */
export async function whatsappChecksAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const connection = await getConnection("whatsapp");
  const account = await whatsappAccount();
  const app = await metaApp();
  const checks: CheckResult[] = [];
  if (!account) {
    checks.push({
      name: "Account details",
      state: "failed",
      detail: "Save the Phone Number ID, account ID and token first."
    });
  } else {
    const info = await phoneNumberInfo(account);
    if (info.ok) {
      checks.push({ name: "Access token", state: "ok", detail: "Meta accepts the token." });
      const quality = info.data.quality_rating ?? "UNKNOWN";
      checks.push({
        name: "Phone number",
        state: quality === "RED" ? "failed" : quality === "YELLOW" ? "warning" : "ok",
        detail: `${info.data.display_phone_number ?? ""} ${info.data.verified_name ? `(${info.data.verified_name})` : ""}. Quality: ${quality.toLowerCase()}. Display name: ${(info.data.name_status ?? "unknown").toLowerCase().replaceAll("_", " ")}.`
      });
    } else {
      checks.push({ name: "Access token", state: "failed", detail: explainGraphError(info.error) });
    }
    const apps = await subscribedApps(account);
    if (!apps.ok) checks.push({ name: "Webhook subscription", state: "failed", detail: explainGraphError(apps.error) });
    else {
      const ours = apps.data.some((item) => item.whatsapp_business_api_data?.id === app.appId);
      checks.push({
        name: "Webhook subscription",
        state: ours ? "ok" : apps.data.length > 0 ? "warning" : "failed",
        detail: ours
          ? "The app gets this account's messages."
          : apps.data.length > 0
            ? "Another app is subscribed. Save the App ID below, then press Subscribe again."
            : "No app is subscribed, so messages won't arrive. Press Subscribe again."
      });
    }
    const templates = await listTemplates(account);
    checks.push(
      templates.ok
        ? {
            name: "Templates",
            state: templates.data.some((item) => item.status === "APPROVED") ? "ok" : "warning",
            detail: `${templates.data.filter((item) => item.status === "APPROVED").length} approved of ${templates.data.length}.`
          }
        : { name: "Templates", state: "failed", detail: explainGraphError(templates.error) }
    );
  }
  checks.push({
    name: "Webhook settings",
    state: app.appSecret && app.verifyToken ? "ok" : "failed",
    detail:
      app.appSecret && app.verifyToken
        ? "App Secret and verify token are saved."
        : "Save the App Secret below, then paste the callback URL and verify token into the Meta app's webhook settings."
  });
  const { data: settings } = await serviceClient().from("settings").select("last_webhook_at").maybeSingle();
  checks.push({
    name: "Updates from Meta",
    state: settings?.last_webhook_at ? "ok" : "warning",
    detail: settings?.last_webhook_at
      ? `Last update arrived ${new Date(settings.last_webhook_at).toUTCString()}.`
      : "Nothing has arrived yet. Send a WhatsApp message to the number to test."
  });
  await saveConnection("whatsapp", {
    details: { ...connection.details, checks, checkedAt: new Date().toISOString() }
  });
  refresh();
  const problems = checks.filter((check) => check.state === "failed").length;
  return problems
    ? failed(`${problems} check${problems === 1 ? "" : "s"} failed. See how to fix each one below.`)
    : done("All checks passed.");
}

export async function subscribeWhatsAppAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const account = await whatsappAccount();
  if (!account) return failed("Connect WhatsApp first.");
  const result = await subscribeApp(account);
  if (!result.ok) return failed(explainGraphError(result.error));
  const connection = await getConnection("whatsapp");
  await saveConnection("whatsapp", { details: { ...connection.details, subscribed: true } });
  refresh();
  return done("Subscribed. Messages to the number now arrive here.");
}

/** Templates and campaigns only to people who opted in (anyone who wrote in counts). */
export async function saveOptInAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const { error } = await serviceClient()
    .from("settings")
    .update({ opt_in_only: form.get("opt_in_only") === "on" })
    .eq("id", true);
  if (error) return failed();
  refresh();
  return done("Saved.");
}

/** Adds a number to the opt-out list by hand. */
export async function optOutAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const phone = normalizePhone(field(form, "phone", 30));
  if (!phone) return failed("Type the number with its country code, like 919876543210.");
  const { error } = await serviceClient()
    .from("contacts")
    .upsert(
      { channel: "whatsapp", external_id: phone, opted_out: true, opted_in: false },
      { onConflict: "channel,external_id" }
    );
  if (error) return failed();
  await addLog("messaging", "A number was added to the opt-out list by hand.", { channel: "whatsapp" });
  refresh();
  return done("Added. This number gets no more messages.");
}

/** Takes a number off the opt-out list (only when the customer asked, for example by replying START). */
export async function optInAgainAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("contact");
  if (!isUuid(id)) return failed("That number wasn't found.");
  const { error } = await serviceClient()
    .from("contacts")
    .update({ opted_out: false })
    .eq("id", id)
    .eq("channel", "whatsapp");
  if (error) return failed();
  await addLog("messaging", "A number was taken off the opt-out list by hand.", { channel: "whatsapp" });
  refresh();
  return done("Taken off the list.");
}

/** The away message: on or off, its words, the time zone and the hours for each day. */
export async function saveAwayAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const on = form.get("away_on") === "on";
  const text = field(form, "away_text", 1000);
  const timeZone = field(form, "time_zone", 64);
  if (!timeZones((await getSettings()).time_zone).includes(timeZone)) return failed("Choose a time zone.");
  if (on && !text) return failed("Write the away message, or switch it off.");
  const hours: OpeningDay[] = weekDays.map((_, index) => ({
    open: form.get(`open_${index}`) === "on",
    from: field(form, `from_${index}`, 5) || "09:00",
    to: field(form, `to_${index}`, 5) || "18:00"
  }));
  // A day may run past midnight (22:00 to 02:00), but not start and end at the same time.
  if (!isValidHours(hours) || hours.some((day) => day.open && day.from === day.to)) {
    return failed("Check the hours: each open day needs different opening and closing times.");
  }
  const { error } = await serviceClient()
    .from("settings")
    .update({ away_on: on, away_text: text, time_zone: timeZone, away_hours: hours })
    .eq("id", true);
  if (error) return failed();
  refresh();
  return done(on ? "Saved. The away message is on." : "Saved. The away message is off.");
}
