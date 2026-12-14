import { Suspense } from "react";
import { requireStaff } from "@/lib/staff";
import { PasswordForm } from "./PasswordForm";

const roleLabels = {
  owner: "Owner",
  manager: "Manager",
  kitchen: "Kitchen"
} as const;

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Account</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl bg-white" aria-hidden />}>
        <Account />
      </Suspense>
    </div>
  );
}

async function Account() {
  const staff = await requireStaff();
  return (
    <>
      <section className="card p-4 sm:p-5" aria-labelledby="you-heading">
        <h2 id="you-heading" className="text-lg font-semibold">
          You
        </h2>
        <dl className="mt-3 space-y-3 text-sm">
          <div>
            <dt className="text-muted">Name</dt>
            <dd className="break-words font-medium">{staff.name}</dd>
          </div>
          <div>
            <dt className="text-muted">Email</dt>
            <dd className="break-all font-medium">{staff.email || "Not available"}</dd>
          </div>
          <div>
            <dt className="text-muted">Role</dt>
            <dd className="font-medium">{roleLabels[staff.role]}</dd>
          </div>
        </dl>
      </section>
      <section className="card p-4 sm:p-5" aria-labelledby="password-heading">
        <h2 id="password-heading" className="text-lg font-semibold">
          Change your password
        </h2>
        <PasswordForm />
      </section>
    </>
  );
}
