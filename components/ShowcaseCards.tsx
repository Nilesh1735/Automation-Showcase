import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { entryHref, type ShowcaseEntry } from "@/lib/showcase";
import { accessWhatsAppUrl } from "@/lib/studio";

/** Showcase cards, shared by the home page and the section pages so both look the same. */

function CardLink({ href, className, label, children }: { href: string; className: string; label?: string; children: React.ReactNode }) {
  if (/^https?:\/\//.test(href)) {
    return (
      <a className={className} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
        {children}
      </a>
    );
  }
  return (
    <Link className={className} href={href} aria-label={label}>
      {children}
    </Link>
  );
}

function EntryCard({ entry, preload, single, heading }: { entry: ShowcaseEntry; preload: boolean; single: boolean; heading: "h2" | "h3" }) {
  const href = entryHref(entry);
  const external = entry.kind === "site";
  const Heading = heading;
  return (
    <article className="anc-live-card">
      <CardLink href={href} className="anc-live-media" label={`Open ${entry.name}${external ? " (opens in a new tab)" : ""}`}>
        <span className="anc-window-bar" aria-hidden="true">
          <i />
          <i />
          <i />
          <b>{entry.addressBar ?? entry.name}</b>
        </span>
        {entry.screenshot && (
          <Image
            src={entry.screenshot.src}
            alt={entry.screenshot.alt}
            sizes={single ? "(max-width: 1024px) calc(100vw - 32px), 720px" : "(max-width: 720px) calc(100vw - 32px), 588px"}
            placeholder={preload ? "empty" : "blur"}
            preload={preload}
            fetchPriority={preload ? "high" : undefined}
          />
        )}
      </CardLink>
      <div className="anc-live-body">
        <span className="anc-label">{entry.label}</span>
        <Heading className="anc-card-title">{entry.name}</Heading>
        <p>{entry.description}</p>
        <div className="anc-live-actions">
          <CardLink href={href} className="anc-button">
            Try it live
            {external && (
              <>
                <ArrowUpRight size={15} aria-hidden="true" />
                <span className="visually-hidden"> {entry.name} (opens in a new tab)</span>
              </>
            )}
            {!external && <span className="visually-hidden"> {entry.name}</span>}
          </CardLink>
        </div>
        {entry.needsSignIn && (
          <p className="anc-signin-note">
            Sign-in needed.{" "}
            <a href={accessWhatsAppUrl(entry.name)} target="_blank" rel="noopener noreferrer">
              Ask us on WhatsApp for access<span className="visually-hidden"> to {entry.name} (opens in a new tab)</span>
            </a>
            .
          </p>
        )}
      </div>
    </article>
  );
}

/** One section's cards. `heading` is the card title level: h3 under a section heading, h2 where the page has no h2 above the cards. */
export function SectionCards({
  entries,
  preloadFirst = false,
  heading = "h3"
}: {
  entries: ShowcaseEntry[];
  preloadFirst?: boolean;
  heading?: "h2" | "h3";
}) {
  const single = entries.length === 1;
  return (
    // One card on its own sits beside its screenshot instead of leaving half the row empty.
    <div className={`anc-live-grid${single ? " is-single" : ""}`}>
      {entries.map((entry, index) => (
        <EntryCard key={entry.slug} entry={entry} preload={preloadFirst && index === 0} single={single} heading={heading} />
      ))}
    </div>
  );
}
