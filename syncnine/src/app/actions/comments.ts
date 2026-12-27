"use server";

import { refresh } from "next/cache";
import { facebookAccount, instagramAccount } from "@/lib/connections";
import { done, type FormState, failed, field } from "@/lib/forms";
import { explainGraphError } from "@/lib/meta/graph";
import {
  deleteFacebookComment,
  deleteInstagramComment,
  hideFacebookComment,
  hideInstagramComment,
  replyToFacebookComment,
  replyToInstagramComment
} from "@/lib/meta/social";
import { sendPrivateReply } from "@/lib/outbound";
import { requireStaff } from "@/lib/staff";
import { serviceClient } from "@/lib/supabase/server";

const metaId = /^[0-9_]{5,80}$/;
type Social = "facebook" | "instagram";

function read(form: FormData) {
  const channel = form.get("channel");
  const comment = field(form, "comment", 80);
  const post = field(form, "post", 80);
  if ((channel !== "facebook" && channel !== "instagram") || !metaId.test(comment)) return null;
  return { channel: channel as Social, comment, post: metaId.test(post) ? post : "" };
}

const notConnected = (channel: Social) =>
  failed(`${channel === "facebook" ? "Facebook" : "Instagram"} isn't connected. Connect it in Connect and settings.`);

/** A public reply under a comment. */
export async function commentReplyAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const target = read(form);
  if (!target) return failed("That comment wasn't found.");
  const text = field(form, "text", 2000);
  if (!text) return failed("Write a reply.");
  let result: Awaited<ReturnType<typeof replyToFacebookComment>>;
  if (target.channel === "facebook") {
    const account = await facebookAccount();
    if (!account) return notConnected("facebook");
    result = await replyToFacebookComment(account, target.comment, text);
  } else {
    const account = await instagramAccount();
    if (!account) return notConnected("instagram");
    result = await replyToInstagramComment(account, target.comment, text);
  }
  if (!result.ok) return failed(explainGraphError(result.error));
  if (target.post && result.data.id) {
    await serviceClient().from("comments").upsert(
      {
        channel: target.channel,
        post_meta_id: target.post,
        meta_id: result.data.id,
        parent_meta_id: target.comment,
        body: text,
        from_business: true
      },
      { onConflict: "meta_id", ignoreDuplicates: true }
    );
  }
  refresh();
  return done("Replied.");
}

/** One private message to the person who commented (Meta allows one, within 7 days). */
export async function privateReplyAction(_: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const target = read(form);
  if (!target) return failed("That comment wasn't found.");
  const text = field(form, "text", 1000);
  if (!text) return failed("Write the message.");
  const authorId = field(form, "author_id", 64);
  const authorName = field(form, "author_name", 120);
  const result = await sendPrivateReply(
    target.channel,
    target.comment,
    { id: authorId || `c_${target.comment}`.slice(0, 64), name: authorName },
    text,
    {
      sender: "team",
      sentBy: staff.userId
    }
  );
  if (!result.ok) return failed(result.error);
  await serviceClient()
    .from("comments")
    .upsert(
      {
        channel: target.channel,
        post_meta_id: target.post || "unknown",
        meta_id: target.comment,
        author_id: authorId,
        author_name: authorName,
        private_replied: true
      },
      { onConflict: "meta_id" }
    );
  refresh();
  return done("Sent as a direct message. Their reply arrives in the inbox.");
}

export async function hideCommentAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const target = read(form);
  if (!target) return failed("That comment wasn't found.");
  const hidden = form.get("hidden") === "true";
  let result: Awaited<ReturnType<typeof hideFacebookComment>>;
  if (target.channel === "facebook") {
    const account = await facebookAccount();
    if (!account) return notConnected("facebook");
    result = await hideFacebookComment(account, target.comment, hidden);
  } else {
    const account = await instagramAccount();
    if (!account) return notConnected("instagram");
    result = await hideInstagramComment(account, target.comment, hidden);
  }
  if (!result.ok) return failed(explainGraphError(result.error));
  await serviceClient().from("comments").update({ hidden }).eq("meta_id", target.comment);
  refresh();
  return done(hidden ? "Hidden. Only the person who wrote it and their friends can see it." : "Shown again.");
}

export async function deleteCommentAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const target = read(form);
  if (!target) return failed("That comment wasn't found.");
  let result: Awaited<ReturnType<typeof deleteFacebookComment>>;
  if (target.channel === "facebook") {
    const account = await facebookAccount();
    if (!account) return notConnected("facebook");
    result = await deleteFacebookComment(account, target.comment);
  } else {
    const account = await instagramAccount();
    if (!account) return notConnected("instagram");
    result = await deleteInstagramComment(account, target.comment);
  }
  if (!result.ok) return failed(explainGraphError(result.error));
  await serviceClient().from("comments").delete().eq("meta_id", target.comment);
  refresh();
  return done("Deleted.");
}
