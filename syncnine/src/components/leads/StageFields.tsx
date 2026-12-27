"use client";

import { useId, useState } from "react";
import { type LeadStage, leadStages, type StageNames } from "@/lib/leads";

/** The stage, and why it was lost once "Lost" is chosen. */
export function StageFields({ stage, names, reason }: { stage: LeadStage; names: StageNames; reason: string }) {
  const id = useId();
  const [chosen, setChosen] = useState(stage);
  return (
    <>
      <label htmlFor={`${id}-stage`}>Stage</label>
      <select
        id={`${id}-stage`}
        name="stage"
        value={chosen}
        onChange={(event) => setChosen(event.target.value as LeadStage)}
      >
        {leadStages.map((item) => (
          <option key={item} value={item}>
            {names[item]}
          </option>
        ))}
      </select>
      {chosen === "lost" && (
        <>
          <label htmlFor={`${id}-reason`}>Why was it lost?</label>
          <input
            id={`${id}-reason`}
            name="lost_reason"
            maxLength={300}
            required
            defaultValue={reason}
            placeholder="Chose someone else, too far, no reply"
          />
        </>
      )}
    </>
  );
}
