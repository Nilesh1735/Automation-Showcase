import { renderShareImage, shareImageSize } from "@/lib/og";
import { sectionsPhrase } from "@/lib/showcase";

export const alt = "AgentNine Studio Automation Showcase: automation we've built";
export const size = shareImageSize;
export const contentType = "image/png";
// Built once at build time: the site is a static export for Cloudflare Pages.
export const dynamic = "force-static";

export default function OpenGraphImage() {
  return renderShareImage({ headline: "Automation we've built.", line: `${sectionsPhrase()}. Try them live.` });
}
