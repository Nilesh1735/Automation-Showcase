"use client";

import { useLinkStatus } from "next/link";

/** Inside a link: dims it and says "Opening" while the page it leads to is on its way. */
export function LinkBusy() {
  const { pending } = useLinkStatus();
  return pending ? <span className="anc-link-busy visually-hidden">Opening</span> : null;
}
