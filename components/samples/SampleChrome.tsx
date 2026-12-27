import Link from "next/link";
import { HubBrand } from "@/components/HubChrome";
import { AssistantSample } from "@/components/samples/AssistantSample";
import { CrmSample } from "@/components/samples/CrmSample";
import { SocialSample } from "@/components/samples/SocialSample";
import { WorkflowSample } from "@/components/samples/WorkflowSample";
import type { SampleSlug } from "@/lib/sample-builds";
import { studioName } from "@/lib/studio";

/** The dark bar at the top of every sample build page and sample admin. The only place that says the data is made up. */
export function SampleNotice({ slug, place }: { slug: SampleSlug; place: "sample" | "admin" }) {
  return (
    <aside className="anc-notice" aria-label="About this sample build">
      <div className="anc-wrap">
        <p>
          <strong>Sample build by {studioName}</strong> · The conversations and records aren&apos;t real
        </p>
        {place === "sample" ? (
          <Link href={`/showcase/${slug}/admin`}>See its sample admin</Link>
        ) : (
          <Link href={`/showcase/${slug}`}>Back to the sample</Link>
        )}
      </div>
    </aside>
  );
}

export function SampleExperience({ slug }: { slug: SampleSlug }) {
  if (slug === "assistant") return <AssistantSample />;
  if (slug === "crm") return <CrmSample />;
  if (slug === "syncnine") return <SocialSample />;
  return <WorkflowSample />;
}

/** What a real build adds, said plainly under each sample. */
export const realBuildNotes: Record<SampleSlug, string[]> = {
  assistant: [
    "This sample matches simple phrases and has no AI model behind it.",
    "A real assistant answers only from the information you approve, and hands the chat to your team when it can't answer.",
    "It can run on your website or on WhatsApp. A tool named here isn't an existing integration, and WhatsApp and AI usage are paid separately."
  ],
  crm: [
    "A real CRM is set up around your own stages, lead sources and team.",
    "Leads can arrive from your website form or WhatsApp once those are connected for you. WhatsApp usage is paid separately.",
    "The board, reminders and activity log work the same way, with your team signing in."
  ],
  syncnine: [
    "This sample isn't linked to WhatsApp, Instagram or Facebook, so nothing you do here is sent anywhere.",
    "A real build links your own WhatsApp number, Instagram account and Facebook Page. What can connect depends on each platform's access, which we confirm before work starts.",
    "Templates still need Meta's approval, and WhatsApp messaging and API usage are paid separately."
  ],
  workflow: [
    "A real workflow runs on your own rules: the areas you serve, how urgent jobs are handled and who picks them up.",
    "It can connect your website form, WhatsApp and CRM. A tool named here isn't an existing integration, and WhatsApp and API usage are paid separately.",
    "Each run is logged, so you can see what happened to every enquiry."
  ]
};

/** Header for the sample admin panel: the hub's brand and sign-out. The notice bar below links back to the sample. */
export function AdminHeader({ slug }: { slug: SampleSlug }) {
  return (
    <header className="anc-nav anc anc-chrome">
      <div className="anc-wrap anc-nav-inner">
        <HubBrand />
        <div className="anc-nav-actions">
          <form method="post" action="/api/sample-admin/sign-out">
            <input type="hidden" name="slug" value={slug} />
            <button type="submit" className="anc-button anc-button-small">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
