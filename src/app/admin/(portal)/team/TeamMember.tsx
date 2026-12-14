"use client";

import { useState, useTransition } from "react";
import { removeStaffAction, setStaffRoleAction } from "@/app/admin/actions";
import type { StaffRole } from "@/lib/staff";

export type Member = {
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  isYou: boolean;
};

const roleLabels: Record<StaffRole, string> = {
  owner: "Owner",
  manager: "Manager",
  kitchen: "Kitchen"
};

export function TeamMember({ member }: { member: Member }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const selectId = `role-${member.userId}`;

  function changeRole(role: string) {
    setError("");
    start(async () => {
      const result = await setStaffRoleAction(member.userId, role);
      if (result.error) setError(result.error);
    });
  }

  function remove() {
    setError("");
    start(async () => {
      const result = await removeStaffAction(member.userId);
      if (result.error) setError(result.error);
      setConfirming(false);
    });
  }

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-semibold">
            {member.name} {member.isYou && <span className="chip ml-1 align-middle">You</span>}
          </p>
          <p className="break-all text-sm text-muted">{member.email || "No email on file"}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-40 flex-1 sm:max-w-52">
          <label htmlFor={selectId} className="label">
            Role
          </label>
          <select
            id={selectId}
            className="field"
            value={member.role}
            disabled={member.isYou || pending}
            onChange={(event) => changeRole(event.target.value)}
          >
            {(Object.keys(roleLabels) as StaffRole[]).map((role) => (
              <option key={role} value={role}>
                {roleLabels[role]}
              </option>
            ))}
          </select>
        </div>
        {!member.isYou &&
          (confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted">Remove {member.name}? They lose access.</span>
              <button type="button" className="btn btn-ink btn-small min-h-11" onClick={remove} disabled={pending}>
                {pending ? "Removing..." : "Yes, remove"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small min-h-11"
                onClick={() => setConfirming(false)}
                disabled={pending}
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-small min-h-11"
              onClick={() => setConfirming(true)}
              disabled={pending}
            >
              Remove
            </button>
          ))}
      </div>
      {error && (
        <p className="mt-2 text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
