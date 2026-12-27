// Relative import: the Cloudflare Pages Functions bundle this file too (functions/_shared/sample-admin.ts).
import { whatsAppNumber } from "./studio";

/**
 * The sample builds: tools that run entirely in the visitor's browser, for one made-up home-repair and AC
 * service business. No AI model, no WhatsApp connection, no keys; nothing is sent anywhere. What a visitor changes
 * is kept in their own browser (localStorage) until they press Reset.
 *
 * This file is bundled into browser code, so it holds only public sample builds. Other builds live in
 * lib/showcase.ts (server only).
 */
export const sampleBuilds = [
  {
    slug: "assistant",
    name: "Service chat assistant",
    section: "ai-assistants",
    description:
      "A chat assistant for a home-repair and AC service. It answers common questions from approved answers and hands the chat to the team when it can't.",
    tryLive: "Ask about opening hours or booking a visit, or ask for a person."
  },
  {
    slug: "crm",
    name: "Lead pipeline",
    section: "crm",
    description:
      "Leads from the website form and WhatsApp on one board, moved from New to Won, with follow-up reminders for what's due today.",
    tryLive: "Add a lead, move it along the board and clear today's follow-ups."
  },
  {
    slug: "syncnine",
    name: "SyncNine",
    section: "crm",
    description:
      "WhatsApp, Instagram and Facebook chats, leads, campaigns and posts in one place, with auto-replies, follow-ups and brand collabs.",
    tryLive: "Watch a message become a lead, reply to a chat, set up an auto-reply and invite a brand to a post."
  },
  {
    slug: "workflow",
    name: "Enquiry workflow",
    section: "workflow-automation",
    description: "Send an enquiry and watch it get checked, added to the CRM and given a follow-up, one step at a time.",
    tryLive: "Send a sample enquiry and watch each step run."
  }
] as const;

export type SampleSlug = (typeof sampleBuilds)[number]["slug"];

export function isSampleSlug(slug: string | undefined): slug is SampleSlug {
  return sampleBuilds.some((sample) => sample.slug === slug);
}

export function getSampleBuild(slug: SampleSlug) {
  const sample = sampleBuilds.find((item) => item.slug === slug);
  if (!sample) throw new Error(`Unknown sample build "${slug}"`);
  return sample;
}

/** WhatsApp link for asking for the sample admin sign-in details. */
export function sampleAdminWhatsAppUrl(sampleName: string) {
  const message = `Hi AgentNine Studio, please send me the sign-in details for the ${sampleName} sample admin.`;
  return `https://wa.me/${whatsAppNumber}?text=${encodeURIComponent(message)}`;
}
