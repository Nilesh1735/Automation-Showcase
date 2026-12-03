import type { Metadata } from "next";
import Link from "next/link";
import { ClosingBand, HubFooter, HubHeader } from "@/components/HubChrome";
import { findComparison } from "@/lib/comparison-pages";
import { pageUpdated } from "@/lib/page-dates";
import { showcaseSections } from "@/lib/showcase";
import { shareMetadata } from "@/lib/site";
import { breadcrumb, comparisonGraph, JsonLd, siteGraph } from "@/lib/structured-data";
import { studioAboutUrl, studioFeesUrl } from "@/lib/studio";
import { studioTeam } from "@/lib/studio-team";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function comparisonMetadata(slug: string): Metadata {
  const page = findComparison(slug);
  return {
    title: page.metaTitle,
    description: page.metaDescription,
    alternates: { canonical: page.path },
    ...shareMetadata(`${page.metaTitle} | AgentNine Studio`, page.metaDescription, page.path)
  };
}

/** A comparison page, as on the Studio site: the answer first, a side-by-side table, which one fits, then questions. */
export function ComparisonPage({ slug }: { slug: string }) {
  const page = findComparison(slug);
  const [first, secondOption] = page.options;
  const second = secondOption.charAt(0).toLowerCase() + secondOption.slice(1);
  const author = studioTeam[0];
  const updated = pageUpdated(page.path);
  const section = showcaseSections.find((item) => item.id === page.section);

  return (
    <>
      <JsonLd
        graph={[
          ...siteGraph,
          breadcrumb([
            { name: "Home", path: "/" },
            ...(section ? [{ name: section.title, path: `/${section.id}` }] : []),
            { name: page.shortTitle, path: page.path }
          ]),
          ...comparisonGraph(page)
        ]}
      />
      <HubHeader />
      <main id="main" className="anc anc-chrome">
        <section className="anc-hero" aria-labelledby="comparison-title">
          <div className="anc-wrap">
            <h1 id="comparison-title">{page.title}</h1>
            <p className="anc-lead">{page.answer}</p>
            <div className="anc-hero-actions">
              <Link className="anc-button" href={page.sample.href}>
                Try it live<span className="visually-hidden"> {page.sample.name}</span>
              </Link>
              {section && (
                <Link className="anc-button anc-button-ghost" href={`/${section.id}`}>
                  {section.title}
                </Link>
              )}
            </div>
          </div>
        </section>

        <section className="anc-section anc-section-top" aria-labelledby="compare-title">
          <div className="anc-wrap">
            <div className="anc-heading">
              <h2 id="compare-title">How do they differ?</h2>
              <p>
                {first} and a {second}, side by side.
              </p>
            </div>
            <p className="anc-byline">
              Written by <a href={studioAboutUrl}>{author.name}</a>, {author.role}. Updated{" "}
              <time dateTime={updated}>{dateFormat.format(new Date(updated))}</time>.
            </p>
            <div className="anc-table-card">
              <table className="anc-table anc-compare-table">
                <caption className="visually-hidden">
                  {first} compared with a {second}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Topic</th>
                    <th scope="col">{first}</th>
                    <th scope="col">{secondOption}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td data-label={first}>{row.values[0]}</td>
                      <td data-label={secondOption}>{row.values[1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="anc-section anc-section-tint" aria-labelledby="fit-title">
          <div className="anc-wrap">
            <div className="anc-heading">
              <h2 id="fit-title">Which one fits your team?</h2>
              <p>Most teams fit one of these clearly. If yours sits in between, we&apos;ll go through it with you.</p>
            </div>
            <div className="anc-fit-grid">
              {page.fits.map((fit) => (
                <article key={fit.title} className="anc-service">
                  <h3>{fit.title}</h3>
                  <ul className="anc-points">
                    {fit.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="anc-section" aria-labelledby="faq-title">
          <div className="anc-wrap">
            <div className="anc-faq">
              <div className="anc-heading">
                <h2 id="faq-title">Common questions</h2>
              </div>
              <ul className="anc-points">
                {page.faqs.map((faq) => (
                  <li key={faq.question}>
                    <h3>{faq.question}</h3>
                    <p>{faq.answer}</p>
                  </li>
                ))}
              </ul>
              <p className="anc-lead">
                How fees work:{" "}
                <a className="anc-inline-link" href={studioFeesUrl}>
                  Ways to work on agentninestudio.com
                </a>
                .
              </p>
            </div>
          </div>
        </section>

        <ClosingBand />
      </main>
      <HubFooter />
    </>
  );
}
