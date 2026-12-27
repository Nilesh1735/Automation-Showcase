import { describe, expect, it } from "vitest";
import { comparisonPages } from "@/lib/comparison-pages";
import { sampleBuilds } from "@/lib/sample-builds";
import { defaultAssistantData } from "@/lib/samples/assistant";
import { defaultCrmData } from "@/lib/samples/crm";
import { defaultSocialData } from "@/lib/samples/social";
import { defaultWorkflowData } from "@/lib/samples/workflow";
import { showcaseEntries, showcaseSections } from "@/lib/showcase";
import { studioServices } from "@/lib/studio";

const now = new Date(2026, 11, 3, 11, 0);
const visibleText = JSON.stringify({
  showcaseEntries,
  showcaseSections,
  studioServices,
  sampleBuilds,
  comparisonPages,
  assistant: defaultAssistantData(now),
  crm: defaultCrmData(now),
  social: defaultSocialData(now),
  workflow: defaultWorkflowData(now)
});

describe("copy rules for the data files", () => {
  it('never says "demo", "lorem" or "services arm"', () => {
    expect(visibleText).not.toMatch(/demo/i);
    expect(visibleText).not.toMatch(/lorem/i);
    expect(visibleText).not.toMatch(/services arm/i);
  });

  it("has no em dashes", () => {
    expect(visibleText).not.toContain("—");
  });

  it("invents no prices, ratings or reviews", () => {
    expect(visibleText).not.toMatch(/₹|rs\.?\s?\d|\$\d|rating|review|\bstars?\b/i);
  });

  it("never says it diagnoses, triages or assesses anyone", () => {
    expect(visibleText).not.toMatch(/diagnos|triage|assess/i);
  });

  it("claims no WhatsApp Business API connection", () => {
    expect(visibleText).not.toMatch(/whatsapp business api|connected to whatsapp/i);
  });

  it("names no CRM vendors, mobile apps or promised results", () => {
    expect(visibleText).not.toMatch(/hubspot|salesforce|zoho|pipedrive|freshsales|android|\biOS\b|guarantee|more leads|more sales/i);
  });

  it("uses neutral names in the sample data", () => {
    const crm = defaultCrmData(now);
    for (const lead of crm.leads) expect(lead.name).toMatch(/^Customer \d+$/);
    for (const chat of defaultAssistantData(now).chats) expect(chat.customer).toMatch(/^Customer \d+$/);
    for (const contact of defaultSocialData(now).contacts) expect(contact.name).toMatch(/^Customer \d+$/);
    for (const lead of defaultSocialData(now).leads) expect(lead.name).toMatch(/^(?:Lead \d{3})?$/);
    for (const member of defaultSocialData(now).team) expect(member.name).toMatch(/^Team member \d+$/);
  });
});
