import "server-only";
import { cache } from "react";
import { isValidHours, type OpeningDay } from "@/lib/domain";
import { serviceClient } from "@/lib/supabase/server";

export type Settings = {
  business_name: string;
  time_zone: string;
  opt_in_only: boolean;
  away_on: boolean;
  away_text: string;
  away_hours: OpeningDay[];
  reply_within_minutes: number;
};

const fallback: Settings = {
  business_name: "SyncNine",
  time_zone: "Asia/Kolkata",
  opt_in_only: false,
  away_on: false,
  away_text: "",
  away_hours: Array.from({ length: 7 }, (_, day) => ({ open: day < 5, from: "09:00", to: "18:00" })),
  reply_within_minutes: 10
};

/** The workspace settings, once per request. */
export const getSettings = cache(async (): Promise<Settings> => {
  const { data, error } = await serviceClient()
    .from("settings")
    .select("business_name, time_zone, opt_in_only, away_on, away_text, away_hours, reply_within_minutes")
    .maybeSingle();
  // Guessing here could message people who never opted in, so a database that doesn't answer is an error.
  if (error) throw new Error(`The settings couldn't be read (${error.message}).`);
  if (!data) return fallback;
  return { ...fallback, ...data, away_hours: isValidHours(data.away_hours) ? data.away_hours : fallback.away_hours };
});
