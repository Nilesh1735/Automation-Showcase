import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SampleAdminPanel } from "@/components/samples/SampleAdminPanel";
import { AdminHeader, SampleNotice } from "@/components/samples/SampleChrome";
import { isSampleSlug } from "@/lib/sample-builds";
import { getHubPageEntry, hubPageEntries } from "@/lib/showcase";

type PanelPageProps = { params: Promise<{ slug: string }> };

// The sample admin itself. Built ahead of time, but Cloudflare serves it, its page data and its prefetch files
// only to a visitor with a valid sample admin session (functions/showcase/_middleware.ts); everyone else is sent
// to the sign-in page. Its data lives in the visitor's own browser.
export const dynamicParams = false;

export function generateStaticParams() {
  return hubPageEntries().map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({ params }: PanelPageProps): Promise<Metadata> {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry) return { title: "Page not found" };
  return { title: `${entry.name} sample admin`, robots: { index: false, follow: false } };
}

export default async function PanelPage({ params }: PanelPageProps) {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry || !isSampleSlug(slug)) notFound();

  return (
    <>
      <a className="anc-skip anc anc-chrome" href="#main">
        Skip to content
      </a>
      <AdminHeader slug={slug} />
      <main id="main" className="anc anc-chrome anc-admin">
        <SampleNotice slug={slug} place="admin" />
        <div className="anc-wrap anc-admin-body">
          <h1>{entry.name} admin</h1>
          <SampleAdminPanel slug={slug} />
        </div>
      </main>
    </>
  );
}
