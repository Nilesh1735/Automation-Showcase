import "server-only";
import type { Channel } from "@/lib/domain";
import { logProblem } from "@/lib/problem";
import { serviceClient } from "@/lib/supabase/server";

export const logAreas = [
  "campaign",
  "messaging",
  "automation",
  "webhook",
  "templates",
  "flows",
  "media",
  "api",
  "system",
  "posting",
  "connect",
  "leads"
] as const;
export type LogArea = (typeof logAreas)[number];

/**
 * Adds a line to the activity log shown under Logs. Never holds a token, a message body or a phone number: say what
 * happened and to which record, not what was written.
 */
export async function addLog(
  area: LogArea,
  body: string,
  options: { channel?: Channel; level?: "info" | "error" } = {}
) {
  const { error } = await serviceClient()
    .from("logs")
    .insert({ area, body: body.slice(0, 1000), channel: options.channel ?? null, level: options.level ?? "info" });
  if (error) logProblem("a log line couldn't be saved", { error: error.message });
}

export async function addRuleLog(entry: {
  ruleId: string | null;
  ruleName: string;
  channel: Channel;
  contactId: string | null;
  outcome: "sent" | "failed" | "skipped";
  detail: string;
}) {
  const { error } = await serviceClient()
    .from("rule_log")
    .insert({
      rule_id: entry.ruleId,
      rule_name: entry.ruleName.slice(0, 60),
      channel: entry.channel,
      contact_id: entry.contactId,
      outcome: entry.outcome,
      detail: entry.detail.slice(0, 500)
    });
  if (error) logProblem("a rule log line couldn't be saved", { error: error.message });
}
