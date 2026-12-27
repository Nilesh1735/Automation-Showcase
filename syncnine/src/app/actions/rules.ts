"use server";

import { refresh } from "next/cache";
import { type Channel, type MatchMode, parseKeywords, regexProblem } from "@/lib/domain";
import { done, type FormState, failed, field, isUuid } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { staffWithRole } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";
import { type TemplateComponent, templateShape } from "@/lib/templates";

const adminsOnly = "Only owners and admins can change rules.";
const channels = new Set<Channel>(["whatsapp", "instagram", "facebook"]);
const matches = new Set<MatchMode>(["contains", "exact", "regex"]);

/** Adds a rule at the bottom of the list, or saves changes to one. */
export async function saveRuleAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const channel = field(form, "channel", 20) as Channel;
  if (!channels.has(channel)) return failed("That channel wasn't found.");
  const trigger = channel === "whatsapp" ? "message" : field(form, "trigger", 20);
  if (trigger !== "message" && trigger !== "comment") return failed("Choose when the rule runs.");
  const name = field(form, "name", 60);
  if (!name) return failed("Name the rule.");
  const matchField = field(form, "match", 20);
  const any = matchField === "any";
  const match = (any ? "contains" : matchField) as MatchMode;
  if (!any && !matches.has(match)) return failed("Choose how keywords match.");
  const keywords = any ? [] : parseKeywords(field(form, "keywords", 4000), match);
  if (!any && keywords.length === 0) return failed("Add at least one keyword, or choose Any message.");
  if (match === "regex") {
    for (const pattern of keywords) {
      const problem = regexProblem(pattern);
      if (problem) return failed(problem);
    }
  }
  const action = trigger === "comment" ? "reply" : channel === "whatsapp" ? field(form, "action", 20) : "text";
  if (!["text", "template", "flow", "reply"].includes(action)) return failed("Choose what the rule sends.");
  const reply = field(form, "reply", 1000);
  const privateReply = trigger === "comment" ? field(form, "private_reply", 1000) : "";
  if (action === "text" && !reply) return failed("Write the reply.");
  if (action === "reply" && !reply && !privateReply) return failed("Write a public reply, a private reply or both.");
  const db = serviceClient();
  let templateId: string | null = null;
  let flowId: string | null = null;
  if (action === "template") {
    const chosen = form.get("template");
    if (!isUuid(chosen)) return failed("Choose a template.");
    const { data: template } = await db
      .from("templates")
      .select("id, status, category, components")
      .eq("id", chosen)
      .maybeSingle();
    if (template?.status !== "APPROVED") return failed("Choose an approved template.");
    const shape = templateShape((template.components ?? []) as TemplateComponent[]);
    if (shape.needsMedia || !shape.sendable || template.category === "AUTHENTICATION") {
      return failed("Rules can use templates without a photo, video or PDF header.");
    }
    templateId = template.id;
  }
  if (action === "flow") {
    const chosen = form.get("flow");
    if (!isUuid(chosen)) return failed("Choose a form.");
    const { data: flow } = await db.from("flows").select("id, status").eq("id", chosen).maybeSingle();
    if (flow?.status !== "PUBLISHED") return failed("Choose a published form.");
    flowId = flow.id;
  }
  const postIds =
    trigger === "comment" && form.get("posts") === "some"
      ? form
          .getAll("post_ids")
          .filter((value): value is string => typeof value === "string" && /^[0-9_]{5,60}$/.test(value))
          .slice(0, 50)
      : [];
  if (trigger === "comment" && form.get("posts") === "some" && postIds.length === 0)
    return failed("Choose at least one post.");
  const row = {
    channel,
    trigger,
    name,
    keywords,
    match,
    action,
    reply,
    private_reply: privateReply,
    template_id: templateId,
    flow_id: flowId,
    post_ids: postIds,
    followers_only: channel === "instagram" && form.get("followers_only") === "on",
    save_lead: form.get("save_lead") === "on"
  };
  const id = form.get("rule");
  if (isUuid(id)) {
    const { error } = await db.from("rules").update(row).eq("id", id).eq("channel", channel);
    if (error) return failed();
  } else {
    const { data: last } = await db
      .from("rules")
      .select("position")
      .eq("channel", channel)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await db.from("rules").insert({ ...row, position: (last?.position ?? 0) + 1 });
    if (error) return failed();
  }
  await addLog("automation", `Rule ${name} was ${isUuid(id) ? "changed" : "added"}.`, { channel });
  refresh();
  return done(isUuid(id) ? "Saved." : "Added at the bottom of the list. Move it up to check it sooner.");
}

/** Moves a rule up or down (the list order is the order rules are checked). */
export async function moveRuleAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("rule");
  const direction = form.get("direction");
  if (!isUuid(id) || (direction !== "up" && direction !== "down")) return failed("That rule wasn't found.");
  const db = serviceClient();
  const { data: rule } = await db.from("rules").select("id, channel, trigger, position").eq("id", id).maybeSingle();
  if (!rule) return failed("That rule wasn't found.");
  const { data: rules } = await db.from("rules").select("id, position").eq("channel", rule.channel).order("position");
  const list = rules ?? [];
  const index = list.findIndex((item) => item.id === id);
  const swapWith = list[direction === "up" ? index - 1 : index + 1];
  if (index < 0 || !swapWith) return done("");
  // Renumber the whole list so positions stay unique, then swap the two.
  const order = list.map((item) => item.id);
  order[index] = swapWith.id;
  order[direction === "up" ? index - 1 : index + 1] = id;
  for (const [position, ruleId] of order.entries()) {
    await db
      .from("rules")
      .update({ position: position + 1 })
      .eq("id", ruleId);
  }
  refresh();
  return done("Moved.");
}

export async function toggleRuleAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("rule");
  if (!isUuid(id)) return failed("That rule wasn't found.");
  const active = form.get("active") === "true";
  const { error } = await serviceClient().from("rules").update({ active }).eq("id", id);
  if (error) return failed();
  refresh();
  return done(active ? "Turned on." : "Turned off.");
}

export async function deleteRuleAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed(adminsOnly);
  const id = form.get("rule");
  if (!isUuid(id)) return failed("That rule wasn't found.");
  const { data, error } = await serviceClient().from("rules").delete().eq("id", id).select("name, channel");
  if (error) return failed();
  if (data?.[0]) await addLog("automation", `Rule ${data[0].name} was deleted.`, { channel: data[0].channel });
  refresh();
  return done("Deleted.");
}
