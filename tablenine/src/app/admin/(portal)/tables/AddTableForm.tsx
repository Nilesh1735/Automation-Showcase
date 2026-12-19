"use client";

import { Plus } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { addTableAction } from "../../actions";

type Kind = "table" | "counter" | "room";

const kinds: Record<Kind, { name: string; label: string; placeholder: string; hint: string }> = {
  table: {
    name: "Table",
    label: "Table name or number",
    placeholder: "Like 7 or Patio 2",
    hint: "Guests scan the code, order and pay."
  },
  counter: {
    name: "Pickup counter",
    label: "Counter name",
    placeholder: "Like Counter",
    hint: "Guests order here and collect at the counter."
  },
  room: {
    name: "Hotel room",
    label: "Room number",
    placeholder: "Room number, like 204",
    hint: "Guests order room service. The stay is opened at check-in."
  }
};

export function AddTableForm() {
  const [state, action, pending] = useActionState(addTableAction, {
    error: ""
  });
  const form = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<Kind>("table");

  useEffect(() => {
    if (state.done) {
      form.current?.reset();
      setKind("table");
    }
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
      <label htmlFor="table-kind" className="label">
        What to add
      </label>
      <select
        id="table-kind"
        name="kind"
        className="field mb-3"
        value={kind}
        onChange={(event) => setKind(event.target.value as Kind)}
      >
        <option value="table">{kinds.table.name}</option>
        <option value="counter">{kinds.counter.name}</option>
        <option value="room">{kinds.room.name}</option>
      </select>
      <label htmlFor="table-label" className="label">
        {kinds[kind].label}
      </label>
      <div className="flex gap-2">
        <input
          id="table-label"
          name="label"
          className="field flex-1"
          maxLength={30}
          required
          placeholder={kinds[kind].placeholder}
          aria-describedby="table-kind-hint"
        />
        <button type="submit" className="btn btn-ink shrink-0" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p id="table-kind-hint" className="mt-1.5 text-sm text-muted">
        {kinds[kind].hint}
      </p>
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
