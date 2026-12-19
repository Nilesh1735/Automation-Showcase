"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { addStaffAction, type FormState } from "@/app/admin/actions";

const initial: FormState = { error: "" };

export function AddStaffForm() {
  const [state, action, pending] = useActionState(addStaffAction, initial);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.done) form.current?.reset();
  }, [state]);

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-4 space-y-4"
    >
      <div>
        <label htmlFor="staff-name" className="label">
          Name
        </label>
        <input id="staff-name" name="name" className="field" required maxLength={80} autoComplete="off" />
      </div>
      <div>
        <label htmlFor="staff-email" className="label">
          Email
        </label>
        <input
          id="staff-email"
          name="email"
          type="email"
          className="field"
          required
          maxLength={200}
          autoComplete="off"
        />
      </div>
      <div>
        <label htmlFor="staff-role" className="label">
          Role
        </label>
        <select id="staff-role" name="role" className="field" defaultValue="kitchen">
          <option value="kitchen">Kitchen: orders and menu availability</option>
          <option value="cashier">Front desk / cashier: also billing, rooms and staff orders</option>
          <option value="manager">Manager: also guests, tables and settings</option>
          <option value="owner">Owner: everything, including the team</option>
        </select>
      </div>
      <div>
        <label htmlFor="staff-password" className="label">
          Temporary password
        </label>
        <input
          id="staff-password"
          name="password"
          type="password"
          className="field"
          required
          minLength={10}
          maxLength={200}
          autoComplete="new-password"
        />
        <p className="mt-1 text-xs text-muted">
          At least 10 characters. Tell them in person, and ask them to change it on their Account page.
        </p>
      </div>
      {state.error && (
        <p className="text-sm text-nonveg" role="alert">
          {state.error}
        </p>
      )}
      {state.done && (
        <p className="text-sm text-veg" role="status">
          {state.done}
        </p>
      )}
      <button type="submit" className="btn btn-ink w-full sm:w-auto" disabled={pending}>
        {pending ? "Adding..." : "Add to the team"}
      </button>
    </form>
  );
}
