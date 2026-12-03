import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HubFooter, HubHeader } from "@/components/HubChrome";
import { SampleAdminSignIn } from "@/components/SampleAdminSignIn";
import { SampleNotice } from "@/components/samples/SampleChrome";
import { isSampleSlug, sampleAdminWhatsAppUrl } from "@/lib/sample-builds";
import { getHubPageEntry, hubPageEntries } from "@/lib/showcase";

type AdminPageProps = { params: Promise<{ slug: string }> };

// Built ahead of time: the sign-in page for a sample build's admin. The sign-in itself runs as a Cloudflare Pages
// Function (functions/api/sample-admin/sign-in.ts), and the panel at ./panel is served only with a valid session
// (functions/showcase/_middleware.ts).
export const dynamicParams = false;

export function generateStaticParams() {
  return hubPageEntries().map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({ params }: AdminPageProps): Promise<Metadata> {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry) return { title: "Page not found" };
  return { title: `${entry.name} sample admin`, robots: { index: false, follow: false } };
}

export default async function AdminPage({ params }: AdminPageProps) {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry || !isSampleSlug(slug)) notFound();

  return (
    <>
      <HubHeader />
      <main id="main" className="anc anc-chrome">
        <SampleNotice slug={slug} place="admin" />
        <SampleAdminSignIn slug={slug} sampleName={entry.name} whatsAppUrl={sampleAdminWhatsAppUrl(entry.name)} />
      </main>
      <HubFooter />
    </>
  );
}
