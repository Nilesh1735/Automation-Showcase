import { Suspense } from "react";
import { type Settings, settingsColumns } from "@/lib/data";
import { razorpayKeys } from "@/lib/env";
import { requireManager } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { SettingsForm } from "./SettingsForm";

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-white" aria-hidden />}>
        <SettingsLoader />
      </Suspense>
    </div>
  );
}

async function SettingsLoader() {
  await requireManager();
  const supabase = await staffClient();
  const { data } = await supabase.from("settings").select(settingsColumns).single();
  if (!data) {
    return (
      <p className="rounded-xl border border-line bg-white p-3 text-sm text-nonveg" role="alert">
        The settings didn't load. Refresh the page to try again.
      </p>
    );
  }
  const settings: Settings = { ...data, tax_percent: Number(data.tax_percent) };
  return <SettingsForm settings={settings} payOnlineAvailable={razorpayKeys() !== null} />;
}
