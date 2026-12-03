import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClosingBand, HubFooter, HubHeader } from "@/components/HubChrome";
import { realBuildNotes, SampleExperience, SampleNotice } from "@/components/samples/SampleChrome";
import { isSampleSlug } from "@/lib/sample-builds";
import { getHubPageEntry, hubPageEntries, isListed, publicSections } from "@/lib/showcase";
import { shareMetadata } from "@/lib/site";
import { breadcrumb, JsonLd, siteGraph } from "@/lib/structured-data";

type ShowcasePageProps = { params: Promise<{ slug: string }> };

// Only the sample builds in lib/showcase.ts exist; any other address is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return hubPageEntries().map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({ params }: ShowcasePageProps): Promise<Metadata> {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry) return { title: "Page not found" };
  // Non-public entries keep working at this address but stay out of search and link previews.
  if (!isListed(entry)) return { title: entry.name, robots: { index: false, follow: false } };
  const title = `${entry.name} sample build`;
  return {
    title,
    description: entry.description,
    alternates: { canonical: `/showcase/${slug}` },
    ...shareMetadata(`${title} | AgentNine Studio`, entry.description, `/showcase/${slug}`)
  };
}

export default async function ShowcasePage({ params }: ShowcasePageProps) {
  const { slug } = await params;
  const entry = getHubPageEntry(slug);
  if (!entry || !isSampleSlug(slug)) notFound();

  // Breadcrumb for public pages only: Home, then the section's page (or its place on the home page), then this sample.
  const section = isListed(entry) ? publicSections().find((item) => item.id === entry.section) : null;
  const besideNotes = slug === "assistant";
  const notes = (
    <div className="anc-real-build">
      <h2>In a real build</h2>
      <ul className="anc-points">
        {realBuildNotes[slug].map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  );

  return (
    <>
      {section && (
        <JsonLd
          graph={[
            ...siteGraph,
            breadcrumb([
              { name: "Home", path: "/" },
              { name: section.title, path: section.href },
              { name: entry.name, path: `/showcase/${slug}` }
            ])
          ]}
        />
      )}
      <HubHeader />
      <main id="main" className="anc anc-chrome">
        <SampleNotice slug={slug} place="sample" />
        <section className="anc-hero anc-hero-compact" aria-labelledby="sample-title">
          <div className="anc-wrap">
            <h1 id="sample-title">{entry.name}</h1>
            <p className="anc-lead">{entry.description}</p>
          </div>
        </section>
        <section className="anc-section anc-section-top" aria-label={`Try ${entry.name}`}>
          {/* The chat is narrow, so the notes sit beside it; the board and the workflow need the full width. */}
          <div className={`anc-wrap${besideNotes ? " anc-sample-split" : ""}`}>
            <SampleExperience slug={slug} />
            {besideNotes && notes}
          </div>
        </section>
        {!besideNotes && (
          <section className="anc-section anc-section-tint" aria-label="In a real build">
            <div className="anc-wrap">{notes}</div>
          </section>
        )}
        <ClosingBand likeBuild={`the ${entry.name} sample build`} />
      </main>
      <HubFooter />
    </>
  );
}
