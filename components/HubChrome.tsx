import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { CookieChoicesButton } from "@/components/Analytics";
import { HubMenu } from "@/components/HubMenu";
import { publicSections } from "@/lib/showcase";
import {
  automationServiceUrl,
  hubName,
  hubShortName,
  studioName,
  studioPrivacyUrl,
  studioProcessUrl,
  studioServices,
  studioTermsUrl,
  studioUrl,
  studioWhatsAppUrl,
  websitesShowcaseUrl
} from "@/lib/studio";

type NavLink = { href: string; label: string; external: boolean; current: boolean };

function headerLinks(currentSection?: string): NavLink[] {
  return [
    ...publicSections().map((section) => ({
      href: section.href,
      label: section.title,
      external: false,
      current: section.id === currentSection
    })),
    { href: studioProcessUrl, label: "How we work", external: true, current: false }
  ];
}

/** On dark grounds (the footer) the mark sits on its white rounded tile, so it always reads as red on white. */
export function HubBrand({ tile = false }: { tile?: boolean }) {
  return (
    <Link className="anc-brand" href="/" aria-label={`${hubName} home`}>
      <img
        className="anc-mark"
        src={tile ? "/agentnine-studio-mark-tile.svg" : "/agentnine-studio-mark.svg"}
        alt=""
        width={36}
        height={36}
      />
      <span className="anc-brand-text">
        <strong>{studioName}</strong> <span>{hubShortName}</span>
      </span>
    </Link>
  );
}

/**
 * Studio service bar and sticky header. On the home page it sits inside the `.anc` wrapper; on other pages
 * (`standalone`) each part carries the `.anc` scope itself so the header stays sticky.
 */
export function HubHeader({ onHome = false, currentSection }: { onHome?: boolean; currentSection?: string }) {
  const scope = onHome ? "" : " anc anc-chrome";
  const links = headerLinks(currentSection);
  return (
    <>
      <a className={`anc-skip${scope}`} href="#main">
        Skip to content
      </a>
      <nav className={`anc-family${scope}`} aria-label={`${studioName} services`}>
        <div className="anc-wrap anc-family-inner">
          <a className="anc-family-home" href={studioUrl}>
            {studioName}
          </a>
          <ul>
            {studioServices.map((service) => (
              <li key={service.name}>
                <a href={service.href} aria-current={service.current ? (onHome ? "page" : "true") : undefined}>
                  {service.short}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <header className={`anc-nav${scope}`}>
        <div className="anc-wrap anc-nav-inner">
          <HubBrand />
          <nav className="anc-nav-links" aria-label="Showcase sections">
            {links.map((link) =>
              link.external ? (
                <a key={link.href} href={link.href}>
                  {link.label} ↗
                </a>
              ) : (
                <Link key={link.href} href={link.href} aria-current={link.current ? "page" : undefined}>
                  {link.label}
                </Link>
              )
            )}
          </nav>
          <div className="anc-nav-actions">
            <a
              className="anc-button anc-button-small anc-nav-talk"
              href={studioWhatsAppUrl()}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Talk to us on WhatsApp (opens in a new tab)"
            >
              <MessageCircle size={15} aria-hidden="true" /> <span>Talk to us</span>
            </a>
            <HubMenu
              links={links.map(({ href, label, external }) => ({ href, label: external ? `${label} ↗` : label }))}
              whatsAppUrl={studioWhatsAppUrl()}
            />
          </div>
        </div>
      </header>
    </>
  );
}

export function HubFooter({ onHome = false }: { onHome?: boolean }) {
  const sections = publicSections();
  return (
    <footer className={`anc-footer${onHome ? "" : " anc anc-chrome"}`}>
      <div className="anc-wrap anc-footer-inner">
        <div>
          <HubBrand tile />
          <p>
            Automation builds by <a href={studioUrl}>{studioName}</a>, ready to try live. From the team behind AgentNine.
          </p>
        </div>
        <div>
          <h2>Showcases</h2>
          {sections.map((section) => (
            <Link key={section.id} href={section.href}>
              {section.title}
            </Link>
          ))}
          <a href={websitesShowcaseUrl}>Websites Showcase</a>
        </div>
        <div>
          <h2>{studioName}</h2>
          <a href={studioUrl}>agentninestudio.com</a>
          <a href={studioProcessUrl}>How we work</a>
          {studioServices.map((service) => (
            <a key={service.name} href={service.current ? automationServiceUrl : service.href}>
              {service.name}
            </a>
          ))}
        </div>
        <div>
          <h2>Legal</h2>
          <a href={studioTermsUrl}>Terms</a>
          <a href={studioPrivacyUrl}>Privacy</a>
          <a href="/third-party-notices.txt">Third-party notices</a>
          <CookieChoicesButton />
        </div>
      </div>
      <p className="anc-wrap anc-copyright">
        © {new Date().getFullYear()} {studioName}.
      </p>
    </footer>
  );
}

/** The red closing band at the end of every page. */
export function ClosingBand({ likeBuild }: { likeBuild?: string }) {
  return (
    <section className="anc-cta" aria-labelledby="cta-title">
      <div className="anc-wrap anc-cta-inner">
        <div>
          <h2 id="cta-title">Have a workflow to automate?</h2>
          <p>Tell us how enquiries, follow-ups and records are handled today. We&apos;ll show you what can run on its own.</p>
        </div>
        <a className="anc-button anc-button-light" href={studioWhatsAppUrl(likeBuild)} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={16} aria-hidden="true" /> Talk to us on WhatsApp
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </div>
    </section>
  );
}
