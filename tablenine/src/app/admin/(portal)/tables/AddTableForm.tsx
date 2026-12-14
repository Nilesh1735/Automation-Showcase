"use client";

import { Plus } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { addTableAction } from "../../actions";

export function AddTableForm() {
  const [state, action, pending] = useActionState(addTableAction, {
    error: ""
  });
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
      className="w-full sm:max-w-md"
    >
      <label htmlFor="table-label" className="label">
        Add a table
      </label>
      <div className="flex gap-2">
        <input
          id="table-label"
          name="label"
          className="field flex-1"
          maxLength={30}
          required
          placeholder="Name or number, like 7 or Patio 2"
        />
        <button type="submit" className="btn btn-ink shrink-0" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p className="mt-1.5 min-h-5 text-sm" role={state.error ? "alert" : "status"}>
        {state.error ? (
          <span className="text-nonveg">{state.error}</span>
        ) : (
          <span className="text-veg">{state.done}</span>
        )}
      </p>
    </form>
  );
}
