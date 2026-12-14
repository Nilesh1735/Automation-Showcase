import { Suspense } from "react";
import { requireOwner } from "@/lib/staff";
import { serviceClient, staffClient } from "@/lib/supabase/server";
import { AddStaffForm } from "./AddStaffForm";
import { type Member, TeamMember } from "./TeamMember";

export default function TeamPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Team</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-white" aria-hidden />}>
        <Team />
      </Suspense>
    </div>
  );
}

async function Team() {
  const me = await requireOwner();
  const supabase = await staffClient();
  const [staff, users] = await Promise.all([
    supabase.from("staff").select("user_id, name, role, created_at").order("created_at"),
    serviceClient().auth.admin.listUsers({ perPage: 1000 })
  ]);
  const emails = new Map((users.data?.users ?? []).map((user) => [user.id, user.email ?? ""]));
  const members: Member[] = (staff.data ?? []).map((row) => ({
    userId: row.user_id,
    name: row.name,
    role: row.role as Member["role"],
    email: emails.get(row.user_id) ?? "",
    isYou: row.user_id === me.userId
  }));

  return (
    <>
      {staff.error && (
        <p className="rounded-xl border border-line bg-white p-3 text-sm text-nonveg" role="alert">
          The team didn't load. Refresh the page to try again.
        </p>
      )}
      <section aria-labelledby="members-heading">
        <h2 id="members-heading" className="text-lg font-semibold">
          Who has access
        </h2>
        <ul className="mt-3 space-y-2">
          {members.map((member) => (
            <TeamMember key={member.userId} member={member} />
          ))}
        </ul>
      </section>
      <section className="card p-4 sm:p-5" aria-labelledby="add-heading">
        <h2 id="add-heading" className="text-lg font-semibold">
          Add a team member
        </h2>
        <AddStaffForm />
      </section>
    </>
  );
}
