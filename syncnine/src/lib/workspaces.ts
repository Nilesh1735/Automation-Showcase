import "server-only";
import { directoryClient, workspaceClient, workspaceRemote } from "@/lib/db/server";
import { siteUrl } from "@/lib/env";
import { newPasswordLink } from "@/lib/sign-in";

export type NewWorkspace = {
  /** The Console's id for the client, if it's for one. */
  client?: string;
  business: string;
  name: string;
  email: string;
  licence: string;
};

/** The address where someone chooses a password. It works once, for two days. */
export async function passwordLink(workspace: string, userId: string) {
  const { value, id } = await newPasswordLink(workspace);
  const { error } = await workspaceClient(workspace).rpc("make_link", { user_id: userId, link: id });
  if (error) throw new Error(`The link couldn't be saved (${error.message}).`);
  return `${siteUrl()}/password?key=${value}`;
}

/**
 * Makes a business's own database with its owner in it, and answers the owner's link for choosing a password. Null
 * when the email already signs in somewhere. When a step fails, the email is free again and nothing is left. Asked
 * again for the same client, because the first answer got lost, it answers the workspace it made then.
 */
export async function makeWorkspace({ client, business, name, email, licence }: NewWorkspace) {
  if (client) {
    const made = await directoryClient().rpc("workspace_of_client", { client });
    if (made.error) throw new Error(`The directory didn't answer (${made.error.message}).`);
    if (made.data) {
      const link = await ownerLink(made.data);
      if (link) {
        const { error } = await workspaceClient(made.data).from("subscription").update({ licence }).eq("id", true);
        if (error) throw new Error(error.message);
        return { workspace: made.data as string, link };
      }
      // It stopped before it had an owner, so nobody has used it: start again.
      await undoWorkspace(made.data);
    }
  }
  const { data: workspace, error } = await directoryClient().rpc("add_workspace", { email, client });
  if (error) throw new Error(`The directory didn't answer (${error.message}).`);
  if (!workspace) return null;
  const database = await workspaceRemote(workspace);
  try {
    await database.create();
    const db = workspaceClient(workspace);
    const owner = await db.rpc("add_account", { email, name, role: "owner" });
    if (owner.error) throw new Error(owner.error.message);
    const settings = await db.from("settings").update({ business_name: business }).eq("id", true);
    if (settings.error) throw new Error(settings.error.message);
    const subscription = await db.from("subscription").update({ licence }).eq("id", true);
    if (subscription.error) throw new Error(subscription.error.message);
    return { workspace: workspace as string, link: await passwordLink(workspace, owner.data.user_id) };
  } catch (problem) {
    await undoWorkspace(workspace);
    throw problem;
  }
}

async function undoWorkspace(workspace: string) {
  await directoryClient().rpc("remove_workspace", { workspace });
  const database = await workspaceRemote(workspace);
  await database.destroy().catch(() => undefined);
}

/** A new link for the workspace's first owner, for when they forgot their password. Null when there's no such one. */
export async function ownerLink(workspace: string) {
  const { data } = await workspaceClient(workspace)
    .from("staff")
    .select("user_id")
    .eq("role", "owner")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  return data ? passwordLink(workspace, data.user_id) : null;
}
