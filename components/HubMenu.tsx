"use client";

import { Menu, MessageCircle, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

type HubMenuProps = {
  links: { href: string; label: string }[];
  whatsAppUrl: string;
};

/** Section menu for screens where the header's section links are hidden (under 1024px). The only client component. */
export function HubMenu({ links, whatsAppUrl }: HubMenuProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div className="anc-menu">
      <button
        ref={buttonRef}
        type="button"
        className="anc-menu-button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
      </button>
      <div ref={panelRef} id={panelId} className="anc-menu-panel" hidden={!open}>
        <nav aria-label="Showcase sections">
          {links.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </a>
          ))}
        </nav>
        <a className="anc-button" href={whatsAppUrl} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
          <MessageCircle size={16} aria-hidden="true" /> Talk to us on WhatsApp
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </div>
    </div>
  );
}
