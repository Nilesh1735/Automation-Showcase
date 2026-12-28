import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { directoryClient, workspaceClient } from "@/lib/db/server";
import { networkChecks, takeHits, type VisitorPass, visitorIp } from "@/lib/limiter";
import { signingKey } from "@/lib/signing";
import { currentSession } from "@/lib/workspace";

export type StaffRole = "owner" | "admin" | "agent";
export type StaffMember = { userId: string; name: string; role: StaffRole; email: string };

/**
 * The signed-in staff member. Anyone else goes to the sign-in page. Every page and action starts here; the database
 * checks again on each query made as the staff member.
 */
export const requireStaff = cache(async (): Promise<StaffMember> => {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { data, error } = await workspaceClient(session.database).rpc("who_is", { session: session.id });
  // A database that doesn't answer isn't "signed out": the error page offers another try.
  if (error && error.code !== "no-database") throw new Error(`The team couldn't be read (${error.message}).`);
  if (!data) redirect("/login");
  return { userId: data.user_id, name: data.name, role: data.role, email: data.email };
});

/** Owners and admins: connections, settings, templates, flows, campaigns, rules and posts. */
export async function requireAdmin() {
  const staff = await requireStaff();
  if (staff.role === "agent") redirect("/whatsapp/chat?reason=admins-only");
  return staff;
}

export async function requireOwner() {
  const staff = await requireStaff();
  if (staff.role !== "owner") redirect("/whatsapp/chat?reason=owner-only");
  return staff;
}

export const isAdminRole = (role: StaffRole) => role === "owner" || role === "admin";

/** For server actions: the staff member if their role is allowed, otherwise null (the action answers with an error). */
export async function staffWithRole(minimum: StaffRole): Promise<StaffMember | null> {
  const staff = await requireStaff();
  if (minimum === "owner" && staff.role !== "owner") return null;
  if (minimum === "admin" && !isAdminRole(staff.role)) return null;
  return staff;
}

/** This request's IP, as Cloudflare reports it. */
export async function requestIp() {
  const list = await headers();
  return visitorIp((name) => list.get(name));
}

/** One sign-in try for this network, counted in the directory. */
export async function takeSignInHit(): Promise<VisitorPass> {
  const ip = await requestIp();
  if (!ip) return { ok: false, scope: "busy", retryAfterSeconds: 60 };
  return takeHits(directoryClient(), "sign_in", await networkChecks(await signingKey("network"), "sign_in", ip));
}
