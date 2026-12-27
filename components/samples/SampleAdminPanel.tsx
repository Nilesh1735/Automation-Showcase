import { AssistantAdmin } from "@/components/samples/AssistantAdmin";
import { CrmAdmin } from "@/components/samples/CrmAdmin";
import { SocialAdmin } from "@/components/samples/SocialAdmin";
import { WorkflowAdmin } from "@/components/samples/WorkflowAdmin";
import type { SampleSlug } from "@/lib/sample-builds";

/** The admin for each sample build. Kept apart from the public sample pages so their scripts don't carry it. */
export function SampleAdminPanel({ slug }: { slug: SampleSlug }) {
  if (slug === "assistant") return <AssistantAdmin />;
  if (slug === "crm") return <CrmAdmin />;
  if (slug === "syncnine") return <SocialAdmin />;
  return <WorkflowAdmin />;
}
