import type { SendTrouble } from "@/lib/meta/graph";

/**
 * When a campaign message fails for a reason the next one would share, the campaign holds instead of failing everyone
 * left. It tries again by itself after a wait that grows, and after a day it stops for someone to look at.
 */

const holdMinutes = [1, 5, 15, 30, 60];
/** The account and the template need a person to fix them, so quick tries are pointless. */
const slowStart = 3;
const giveUpAfterMs = 24 * 60 * 60_000;
/** After this many tries that Meta couldn't take, the number itself is the likely problem. */
export const maxTries = 5;

export type Hold = {
  status: "sending" | "paused";
  hold_until: string | null;
  hold_reason: string;
  holds: number;
  held_since: string;
};

export function nextHold(
  campaign: { holds: number; held_since: string | null },
  trouble: SendTrouble,
  reason: string,
  now: Date
): Hold {
  const since = campaign.held_since ? new Date(campaign.held_since) : now;
  const shared = { hold_reason: reason.slice(0, 500), holds: campaign.holds + 1, held_since: since.toISOString() };
  if (now.getTime() - since.getTime() >= giveUpAfterMs) return { ...shared, status: "paused", hold_until: null };
  const step = campaign.holds + (trouble === "account" || trouble === "template" ? slowStart : 0);
  const minutes = holdMinutes[Math.min(step, holdMinutes.length - 1)] ?? 60;
  return { ...shared, status: "sending", hold_until: new Date(now.getTime() + minutes * 60_000).toISOString() };
}

/** What a campaign goes back to once messages get through again, or when someone presses Continue. */
export const noHold = { hold_until: null, hold_reason: "", holds: 0, held_since: null };
