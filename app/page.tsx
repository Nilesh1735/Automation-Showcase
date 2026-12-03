import { ArrowUpRight, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BuildsTable } from "@/components/BuildsTable";
import { ClosingBand, HubFooter, HubHeader } from "@/components/HubChrome";
import { SectionCards } from "@/components/ShowcaseCards";
import { publicSections, sectionsPhrase } from "@/lib/showcase";
import { shareMetadata } from "@/lib/site";
import { entryList, JsonLd, siteGraph } from "@/lib/structured-data";
import { studioName, studioServices, studioWhatsAppUrl } from "@/lib/studio";

const homeTitle = "Automation Showcase | AgentNine Studio";

function homeDescription() {
  return `${sectionsPhrase()} by ${studioName}. Open any of them and try it live.`;
}

export function generateMetadata(): Metadata {
  const description = homeDescription();
  return {
    title: { absolute: homeTitle },
    description,
    alternates: { canonical: "/" },
    ...shareMetadata(homeTitle, description, "/")
  };
}

export default function HomePage() {
  const sections = publicSections();
  const entries = sections.flatMap((section) => section.entries);

  return (
    <div className="anc">
      <JsonLd graph={[...siteGraph, entryList(`Automation built by ${studioName}`, entries)]} />
      <HubHeader onHome />

      <main id="main">
        <section className="anc-hero" aria-labelledby="hero-title">
          <div className="anc-wrap">
            <h1 id="hero-title">Automation we&apos;ve built.</h1>
            <p className="anc-lead">{homeDescription()}</p>
            <div className="anc-hero-actions">
              {sections[0] && (
                <a className="anc-button" href={`#${sections[0].id}`}>
                  See the builds
                </a>
              )}
              <a className="anc-button anc-button-ghost" href={studioWhatsAppUrl()} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={16} aria-hidden="true" /> Talk to us on WhatsApp
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </div>
          </div>
        </section>

        {sections.map((section, index) => (
          <section
            key={section.id}
            className={`anc-section${index % 2 === 1 ? " anc-section-tint" : ""}`}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
          >
            <div className="anc-wrap">
              <div className="anc-heading">
                <h2 id={`${section.id}-title`}>{section.title}</h2>
                {section.hasSamples && <p>{section.intro}</p>}
              </div>
              <SectionCards entries={section.homeEntries} preloadFirst={index === 0} />
              {section.entries.length > section.homeEntries.length && (
                <div className="anc-hero-actions">
                  <Link className="anc-button anc-button-ghost" href={section.href}>
                    {section.seeAll} ({section.entries.length})
                  </Link>
                </div>
              )}
            </div>
          </section>
        ))}

        <section
          className={`anc-section${sections.length % 2 === 1 ? " anc-section-tint" : ""}`}
          id="at-a-glance"
          aria-labelledby="at-a-glance-title"
        >
          <div className="anc-wrap">
            <div className="anc-heading">
              <h2 id="at-a-glance-title">Every build at a glance</h2>
              <p>What each one does, what you can try live and what it&apos;s built with.</p>
            </div>
            <BuildsTable entries={entries} caption={`Automation built by ${studioName}`} />
          </div>
        </section>

        <section
          className={`anc-section${(sections.length + 1) % 2 === 1 ? " anc-section-tint" : ""}`}
          id="services"
          aria-labelledby="services-title"
        >
          <div className="anc-wrap">
            <div className="anc-heading">
              <h2 id="services-title">{studioName} also builds websites, apps and ad campaigns</h2>
              <p>AI, CRM and workflow automation is one of its services. The same team handles the others.</p>
            </div>
            <div className="anc-family-grid">
              {studioServices.map((service) => (
                <article key={service.name} className={`anc-service${service.current ? " is-current" : ""}`}>
                  <h3>{service.name}</h3>
                  <p>{service.summary}</p>
                  {service.current ? (
                    <span className="anc-service-here">You&apos;re here</span>
                  ) : (
                    <a href={service.href}>
                      {service.linkText}
                      <span className="visually-hidden">: {service.name}</span> <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <ClosingBand />
      </main>

      <HubFooter onHome />
    </div>
  );
}
