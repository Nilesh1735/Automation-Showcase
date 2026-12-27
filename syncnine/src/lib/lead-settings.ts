import "server-only";
import { cache } from "react";
import { defaultStageNames, type StageNames, stageNamesFrom } from "@/lib/leads";
import { serviceClient } from "@/lib/supabase/server";

export type LeadSettings = {
  stageNames: StageNames;
  assign: "nobody" | "person" | "turns";
  assignee: string | null;
  /** Who takes turns; empty means the whole team. */
  turns: string[];
  /** Days until the first follow-up; null sets no date. */
  followUpDays: number | null;
};

/** The lead settings, once per request. Kept apart from getSettings() so other pages don't depend on them. */
export const getLeadSettings = cache(async (): Promise<LeadSettings> => {
  const { data } = await serviceClient()
    .from("settings")
    .select("lead_stage_names, lead_assign, lead_assignee, lead_turns, lead_follow_up_days")
    .maybeSingle();
  if (!data) return { stageNames: defaultStageNames, assign: "nobody", assignee: null, turns: [], followUpDays: 1 };
  return {
    stageNames: stageNamesFrom(data.lead_stage_names),
    assign: data.lead_assign,
    assignee: data.lead_assignee,
    turns: data.lead_turns ?? [],
    followUpDays: data.lead_follow_up_days
  };
});
