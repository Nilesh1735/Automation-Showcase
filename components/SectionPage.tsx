import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClosingBand, HubFooter, HubHeader } from "@/components/HubChrome";
import { SectionCards } from "@/components/ShowcaseCards";
import { type ShowcaseSectionId, sectionWithPage } from "@/lib/showcase";
import { shareMetadata } from "@/lib/site";
import { breadcrumb, entryList, JsonLd } from "@/lib/structured-data";

/**
 * A section's own page (/ai-assistants, /crm, /workflow-automation). It exists only once the section has more
 * public entries than `sectionPageAfter` (lib/showcase.ts); until then the address returns a 404 and the section
 * lives on the home page. A section with no public entries is left out everywhere.
 */
export function sectionPageMetadata(id: ShowcaseSectionId): Metadata {
  const section = sectionWithPage(id);
  if (!section) return { title: "Page not found" };
  return {
    title: section.title,
    description: section.pageLead,
    alternates: { canonical: `/${id}` },
    ...shareMetadata(`${section.title} | AgentNine Studio`, section.pageLead, `/${id}`)
  };
}

export function SectionPage({ id }: { id: ShowcaseSectionId }) {
  const section = sectionWithPage(id);
  if (!section) notFound();

  return (
    <>
      <JsonLd
        graph={[
          breadcrumb([
            { name: "Home", path: "/" },
            { name: section.title, path: `/${id}` }
          ]),
          entryList(section.title, section.entries)
        ]}
      />
      <HubHeader currentSection={id} />
      <main id="main" className="anc anc-chrome">
        <section className="anc-hero" aria-labelledby="section-title">
          <div className="anc-wrap">
            <h1 id="section-title">{section.title}</h1>
            <p className="anc-lead">{section.pageLead}</p>
            {section.hasSamples && <p className="anc-lead anc-lead-follow">{section.intro}</p>}
            <div className="anc-hero-actions">
              <Link className="anc-button anc-button-ghost" href="/">
                All builds
              </Link>
            </div>
          </div>
        </section>
        <section className="anc-section anc-section-top" aria-label={`${section.title} builds`}>
          <div className="anc-wrap">
            <SectionCards entries={section.entries} preloadFirst heading="h2" />
          </div>
        </section>
        <ClosingBand />
      </main>
      <HubFooter />
    </>
  );
}
