"use server";

import { refresh } from "next/cache";
import { collabNeedsPage } from "@/lib/collabs";
import { instagramAccount } from "@/lib/connections";
import { done, type FormState, failed, field } from "@/lib/forms";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { answerCollabInvite } from "@/lib/meta/social";
import { staffWithRole } from "@/lib/staff";

/** Accepts or declines another account's invite to be a collaborator on its post. */
export async function answerInviteAction(_: FormState, form: FormData): Promise<FormState> {
  if (!(await staffWithRole("admin"))) return failed("Only owners and admins can answer collab invites.");
  const media = field(form, "media", 64);
  const answer = field(form, "answer", 10);
  if (!/^\d{5,40}$/.test(media) || (answer !== "accept" && answer !== "decline"))
    return failed("That invite wasn't found.");
  const account = await instagramAccount();
  if (account?.login !== "facebook") return failed(collabNeedsPage);
  const result = await answerCollabInvite(account, media, answer === "accept");
  if (!result.ok) return failed(explainGraphError(result.error));
  if (!result.data.success) return failed("Instagram didn't take the answer. Please try again.");
  await addLog("posting", `A collab invite was ${answer === "accept" ? "accepted" : "declined"}.`, {
    channel: "instagram"
  });
  refresh();
  return done(answer === "accept" ? "Accepted. The post now shows on your profile too." : "Declined.");
}
