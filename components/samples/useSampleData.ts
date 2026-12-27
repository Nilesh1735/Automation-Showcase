"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type AssistantData, defaultAssistantData, isAssistantData } from "@/lib/samples/assistant";
import { type CrmData, defaultCrmData, isCrmData } from "@/lib/samples/crm";
import { defaultSocialData, isSocialData, type SocialData } from "@/lib/samples/social";
import { defaultWorkflowData, isWorkflowData, type WorkflowData } from "@/lib/samples/workflow";

/**
 * Sample data kept in the visitor's own browser (localStorage), one versioned key per sample. Nothing is sent
 * anywhere. If the browser blocks storage (some private modes), the sample still works and says that changes
 * won't be kept. A damaged or older copy is replaced with fresh sample data.
 */

export type SampleStore<T> = { key: string; make: (now: Date) => T; validate: (value: unknown) => value is T };

export const assistantStore: SampleStore<AssistantData> = {
  key: "automation-showcase:assistant:v1",
  make: defaultAssistantData,
  validate: isAssistantData
};
export const crmStore: SampleStore<CrmData> = { key: "automation-showcase:crm:v1", make: defaultCrmData, validate: isCrmData };
export const workflowStore: SampleStore<WorkflowData> = {
  key: "automation-showcase:workflow:v1",
  make: defaultWorkflowData,
  validate: isWorkflowData
};

export const socialStore: SampleStore<SocialData> = {
  key: "automation-showcase:syncnine:v1",
  make: defaultSocialData,
  validate: isSocialData
};

/** Every key the showcase may write, for the privacy notes and the tests. */
export const sampleStorageKeys = [assistantStore.key, crmStore.key, workflowStore.key, socialStore.key];

const changeEvent = "automation-showcase-sample-change";

function read<T>(store: SampleStore<T>): { data: T; saved: boolean } {
  try {
    const raw = window.localStorage.getItem(store.key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (store.validate(parsed)) return { data: parsed, saved: true };
    }
    const fresh = store.make(new Date());
    window.localStorage.setItem(store.key, JSON.stringify(fresh));
    return { data: fresh, saved: true };
  } catch {
    return { data: store.make(new Date()), saved: false };
  }
}

function write<T>(store: SampleStore<T>, data: T) {
  try {
    window.localStorage.setItem(store.key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export type SampleStatus = "loading" | "ready" | "unsaved";

export function useSampleData<T>(store: SampleStore<T>) {
  const [state, setState] = useState<{ data: T | null; status: SampleStatus }>({ data: null, status: "loading" });
  const dataRef = useRef<T | null>(null);
  const instance = useRef(Math.random().toString(36).slice(2));

  useEffect(() => {
    const load = () => {
      const { data, saved } = read(store);
      dataRef.current = data;
      setState({ data, status: saved ? "ready" : "unsaved" });
    };
    load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === store.key || event.key === null) load();
    };
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; from: string }>).detail;
      if (detail?.key === store.key && detail.from !== instance.current) load();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(changeEvent, onChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(changeEvent, onChange);
    };
  }, [store]);

  const commit = useCallback(
    (next: T) => {
      dataRef.current = next;
      const saved = write(store, next);
      setState({ data: next, status: saved ? "ready" : "unsaved" });
      window.dispatchEvent(new CustomEvent(changeEvent, { detail: { key: store.key, from: instance.current } }));
    },
    [store]
  );

  /** Applies a change to the latest data and saves it. */
  const update = useCallback(
    (change: (data: T) => T) => {
      if (dataRef.current) commit(change(dataRef.current));
    },
    [commit]
  );

  /** Puts the sample back to its starting data. */
  const reset = useCallback(() => commit(store.make(new Date())), [commit, store]);

  return { data: state.data, status: state.status, update, reset };
}
