import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { serviceClient } from "@/lib/db/server";
import { networkChecks, takeHits, type VisitorPass, visitorIp } from "@/lib/limiter";
import { currentSession } from "@/lib/sign-in";
import { signingKey } from "@/lib/signing";

export type StaffRole = "owner" | "admin";
export type StaffMember = { userId: string; name: string; role: StaffRole; email: string };

/**
 * The signed-in staff member. Anyone else goes to the sign-in page. Every page and action starts here; the database
 * checks again on each query made as the staff member.
 */
export const requireStaff = cache(async (): Promise<StaffMember> => {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { data, error } = await serviceClient().rpc("who_is", { session: session.id });
  // A database that doesn't answer isn't "signed out": the error page offers another try.
  if (error && error.code !== "no-database") throw new Error(`The team couldn't be read (${error.message}).`);
  if (!data) redirect("/login");
  return { userId: data.user_id, name: data.name, role: data.role, email: data.email };
});

/** For server actions: the staff member if their role is allowed, otherwise null (the action answers with an error). */
export async function staffWithRole(minimum: StaffRole): Promise<StaffMember | null> {
  const staff = await requireStaff();
  return minimum === "owner" && staff.role !== "owner" ? null : staff;
}

/** This request's IP, as Cloudflare reports it. */
export async function requestIp() {
  const list = await headers();
  return visitorIp((name) => list.get(name));
}

/** One try for this network, counted in the database: signing in, or "I've paid" on a pay page. */
export async function takeHit(kind: "sign_in" | "pay"): Promise<VisitorPass> {
  const ip = await requestIp();
  if (!ip) return { ok: false, scope: "busy", retryAfterSeconds: 60 };
  return takeHits(serviceClient(), kind, await networkChecks(await signingKey("network"), kind, ip));
}
