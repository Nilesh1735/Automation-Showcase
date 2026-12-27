"use client";

import { useId, useState } from "react";

type Assign = "nobody" | "person" | "turns";

/** Who gets a new lead: nobody, one person, or the team in turn. */
export function AssignFields({
  assign,
  assignee,
  turns,
  team
}: {
  assign: Assign;
  assignee: string | null;
  turns: string[];
  team: { id: string; name: string }[];
}) {
  const id = useId();
  const [chosen, setChosen] = useState<Assign>(assign);
  const choices: [Assign, string][] = [
    ["nobody", "Nobody, the team picks"],
    ["person", "One person"],
    ["turns", "The team in turn"]
  ];
  return (
    <>
      <fieldset>
        <legend>Who gets new leads</legend>
        <div className="anc-choice">
          {choices.map(([value, label]) => (
            <label key={value} className="anc-check">
              <input
                type="radio"
                name="assign"
                value={value}
                checked={chosen === value}
                onChange={() => setChosen(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {chosen === "person" && (
        <>
          <label htmlFor={`${id}-person`}>Person</label>
          <select id={`${id}-person`} name="assignee" defaultValue={assignee ?? ""} required>
            <option value="">Choose a person</option>
            {team.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </>
      )}
      {chosen === "turns" && (
        <fieldset>
          <legend>Who takes turns</legend>
          <div className="anc-choice">
            {team.map((member) => (
              <label key={member.id} className="anc-check">
                <input
                  type="checkbox"
                  name="turns"
                  value={member.id}
                  defaultChecked={turns.length === 0 || turns.includes(member.id)}
                />
                <span>{member.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <p className="anc-field-help">Someone who already handles the person&apos;s chat keeps the lead.</p>
    </>
  );
}
