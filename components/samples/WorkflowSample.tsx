"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ResetButton, SampleState } from "@/components/samples/SampleUi";
import { crmStore, useSampleData, workflowStore } from "@/components/samples/useSampleData";
import { shortTime, zones } from "@/lib/samples/common";
import { leadLabel } from "@/lib/samples/crm";
import { addRun, type Run, runWorkflow, stepTitles, type Urgency, urgencies } from "@/lib/samples/workflow";

const stepOrder = ["capture", "qualify", "crm", "follow-up"] as const;
const stepPause = 800;

const statusLabel = { waiting: "Waiting", running: "Running", done: "Done", stopped: "Stopped", skipped: "Skipped" } as const;

/** The visitor side of the enquiry workflow: send an enquiry, then watch each step run with a log line. */
export function WorkflowSample() {
  const workflow = useSampleData(workflowStore);
  const crm = useSampleData(crmStore);
  const [name, setName] = useState("");
  const [need, setNeed] = useState("AC not cooling");
  const [area, setArea] = useState<string>(zones[0]);
  const [urgency, setUrgency] = useState<Urgency>("today");
  const [run, setRun] = useState<Run | null>(null);
  const [shown, setShown] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    []
  );

  const running = run !== null && shown < run.steps.length;
  const status =
    workflow.status === "loading" || crm.status === "loading"
      ? "loading"
      : workflow.status === "unsaved" || crm.status === "unsaved"
        ? "unsaved"
        : "ready";

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workflow.data || !crm.data || running) return;
    const result = runWorkflow({ name, need, area, urgency }, workflow.data.rules, crm.data, new Date());
    crm.update(() => result.crm);
    workflow.update((current) => addRun(current, result.run));
    for (const timer of timers.current) window.clearTimeout(timer);
    setRun(result.run);
    setShown(0);
    timers.current = result.run.steps.map((_, index) => window.setTimeout(() => setShown(index + 1), stepPause * (index + 1)));
  };

  return (
    <SampleState status={status}>
      {workflow.data && crm.data && (
        <div className="anc-flow">
          <form className="anc-sample anc-fields" onSubmit={onSubmit} aria-labelledby="enquiry-title">
            <h2 id="enquiry-title">Send an enquiry</h2>
            <p className="anc-field-help">As if a customer filled in the website form.</p>
            <label htmlFor="enquiry-name">Name</label>
            <input
              id="enquiry-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={`Customer ${crm.data.nextNumber}`}
              maxLength={60}
            />
            <label htmlFor="enquiry-need">What needs doing</label>
            <input id="enquiry-need" value={need} onChange={(event) => setNeed(event.target.value)} maxLength={80} required />
            <label htmlFor="enquiry-area">Area</label>
            <select id="enquiry-area" value={area} onChange={(event) => setArea(event.target.value)}>
              {zones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
            <fieldset className="anc-choice">
              <legend>When is it needed?</legend>
              {urgencies.map((item) => (
                <label key={item.id}>
                  <input type="radio" name="urgency" value={item.id} checked={urgency === item.id} onChange={() => setUrgency(item.id)} />
                  {item.label}
                </label>
              ))}
            </fieldset>
            <div className="anc-form-actions">
              <button type="submit" className="anc-button" disabled={running}>
                {running ? "Running…" : "Send the enquiry"}
              </button>
            </div>
            <p className="anc-field-help">The West zone is outside the areas served, so an enquiry from there stops at the area check.</p>
          </form>

          <section className="anc-sample anc-run" aria-labelledby="run-title">
            <h2 id="run-title">What happens next</h2>
            <ol className="anc-steps">
              {stepOrder.map((id, index) => {
                const step = run?.steps[index];
                // Revealed one at a time, so the visitor can follow each step as it runs.
                const state = !run ? "waiting" : index < shown && step ? step.status : index === shown ? "running" : "waiting";
                return (
                  <li key={id} className={`anc-step is-${state}`}>
                    <span className="anc-step-mark" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div>
                      <strong>{stepTitles[id]}</strong>
                      <span className="anc-step-state">{statusLabel[state]}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
            <h3>Log</h3>
            {!run ? (
              <p className="anc-sample-empty">Send an enquiry to see each step logged here.</p>
            ) : (
              <ol className="anc-log" aria-live="polite">
                {run.steps.slice(0, shown).map((step) => (
                  <li key={step.id}>
                    <time dateTime={run.at}>{shortTime(run.at)}</time>
                    <span>{step.detail}</span>
                  </li>
                ))}
              </ol>
            )}
            {run && !running && run.outcome === "added" && run.leadNumber !== null && (
              <p className="anc-run-done">
                {leadLabel(run.leadNumber)} is in the lead pipeline. <Link href="/showcase/crm">Open the lead pipeline</Link>
              </p>
            )}
          </section>
          <div className="anc-sample-foot">
            <ResetButton
              onReset={() => {
                workflow.reset();
                setRun(null);
                setShown(0);
              }}
              label="Reset the run history"
            />
          </div>
        </div>
      )}
    </SampleState>
  );
}
