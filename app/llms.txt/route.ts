import { entryHref, publicSections, sectionsPhrase } from "@/lib/showcase";
import { absoluteUrl, siteName, siteUrl } from "@/lib/site";
import {
  studioName,
  studioPrivacyUrl,
  studioProcessUrl,
  studioTermsUrl,
  studioUrl,
  websitesShowcaseUrl,
  whatsAppNumber
} from "@/lib/studio";

// A plain-text summary for AI answer engines (llmstxt.org). Built from public entries only, so entries marked
// public: false never appear.
export const dynamic = "force-static";

export function GET() {
  const lines = [
    `# ${siteName}`,
    "",
    `> ${sectionsPhrase()} built by ${studioName}, from the team behind AgentNine. Each one can be opened and tried live.`,
    "",
    `- Showcase: ${siteUrl}/`,
    `- ${studioName}: ${studioUrl}`,
    `- Websites Showcase: ${websitesShowcaseUrl}`,
    `- How the Studio works with clients: ${studioProcessUrl}`,
    `- Contact on WhatsApp: https://wa.me/${whatsAppNumber}`,
    `- Terms: ${studioTermsUrl}`,
    `- Privacy: ${studioPrivacyUrl}`,
    ""
  ];
  for (const section of publicSections()) {
    lines.push(`## ${section.title}`, "");
    if (section.hasPage) lines.push(`All of them: ${absoluteUrl(section.href)}`, "");
    for (const entry of section.entries) {
      const access = entry.needsSignIn ? " Sign-in needed; ask the Studio on WhatsApp for access." : "";
      lines.push(`- [${entry.name}](${absoluteUrl(entryHref(entry))}): ${entry.description} (${entry.label})${access}`);
    }
    lines.push("");
  }
  lines.push(
    "## Labels",
    "",
    '- "Our own site": a real, live tool the team built for itself.',
    '- "Client site": built for a client, shown once the client has agreed.',
    "- \"Sample build\": made up to show what's possible. It runs in the visitor's browser and its conversations and records aren't real.",
    "",
    "## Notes",
    "",
    "- The assistants answer only from information the business approves, and hand the chat to a person when they can't answer.",
    "- A tool named here is not an existing integration. WhatsApp and AI provider usage are paid separately.",
    ""
  );
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
