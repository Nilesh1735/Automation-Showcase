"use server";

import { refresh } from "next/cache";
import { choosePage, resubscribeInstagram, resubscribePage } from "@/lib/connect";
import { disconnect, getConnection } from "@/lib/connections";
import { done, type FormState, failed, field } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { staffWithRole } from "@/lib/staff";

const adminsOnly = "Only owners and admins can change connections.";

export async function choosePageAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const pageId = field(form, "page", 40);
  if (!/^\d{5,40}$/.test(pageId)) return failed("Choose a Page.");
  const problem = await choosePage(pageId);
  refresh();
  return problem ? failed(problem) : done("Page connected.");
}

export async function resubscribeAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const problem = form.get("channel") === "instagram" ? await resubscribeInstagram() : await resubscribePage();
  refresh();
  return problem ? failed(problem) : done("Subscribed. New messages and comments arrive here.");
}

/** Forgets the Facebook tokens. Instagram connected through the Page goes with it. */
export async function disconnectFacebookAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const instagram = await getConnection("instagram");
  await disconnect("facebook");
  if (instagram.details.login === "facebook") await disconnect("instagram");
  await addLog("connect", "Facebook was disconnected.", { channel: "facebook" });
  refresh();
  return done("Disconnected. The tokens were removed.");
}

export async function disconnectInstagramAction(_: FormState): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  await disconnect("instagram");
  await addLog("connect", "Instagram was disconnected.", { channel: "instagram" });
  refresh();
  return done("Disconnected.");
}
