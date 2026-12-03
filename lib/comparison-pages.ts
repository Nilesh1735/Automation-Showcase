import type { ShowcaseSectionId } from "@/lib/showcase";

/**
 * Comparison pages, following the Studio site's (Nilesh1735/testans src/lib/comparison-pages.ts). General and true:
 * no vendor names, prices or limits. Every claim about the Studio comes from its PRODUCT.md and its AI, CRM and
 * automation service page.
 */
export type ComparisonPage = {
  slug: string;
  path: string;
  section: ShowcaseSectionId;
  shortTitle: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  answer: string;
  options: readonly [string, string];
  rows: readonly { label: string; values: readonly [string, string] }[];
  fits: readonly { title: string; points: readonly string[] }[];
  faqs: readonly { question: string; answer: string }[];
  /** The sample build that lets a visitor try this kind of work. */
  sample: { name: string; href: string };
};

export const comparisonPages: readonly ComparisonPage[] = [
  {
    slug: "existing-or-custom-crm",
    path: "/crm/existing-or-custom-crm",
    section: "crm",
    shortTitle: "Existing CRM or custom CRM",
    title: "Your existing CRM or a custom CRM?",
    metaTitle: "Your existing CRM or a custom CRM",
    metaDescription:
      "How setting up the CRM you already use compares with a custom-built CRM: set-up, running costs, fitting your workflow, connecting your tools and ownership.",
    answer:
      "Setting up the CRM you already use suits most teams whose sales steps fit how that CRM works. A custom CRM suits a team whose leads, steps or records don't fit a standard pipeline. We set up and customise existing CRMs, or build a custom one, and confirm what can connect before work starts.",
    options: ["Your existing CRM", "Custom CRM"],
    rows: [
      {
        label: "What it is",
        values: [
          "The CRM platform your team already uses, set up and customised for how you sell.",
          "A CRM designed and built for your own leads, steps and records."
        ]
      },
      {
        label: "Set-up",
        values: [
          "Pipeline stages, fields, follow-ups and automations configured inside the platform.",
          "Built around your process, so there is more to build before your team starts using it."
        ]
      },
      {
        label: "Running costs",
        values: ["The platform's own plan, plus any paid add-ons.", "Hosting and the services it uses."]
      },
      {
        label: "Fitting your workflow",
        values: [
          "As far as the platform's settings, fields and automations allow.",
          "Built to your workflow. Changes later need a developer."
        ]
      },
      {
        label: "Connecting your tools",
        values: ["Through the integrations and access the platform allows.", "Connected where each tool allows the access the work needs."]
      },
      {
        label: "Ownership",
        values: ["Your records sit in your account on that platform.", "Ownership and handover of the code and data are agreed in writing."]
      }
    ],
    fits: [
      {
        title: "Your existing CRM suits you if",
        points: [
          "Your team already uses it and knows its screens",
          "Your sales steps fit its pipeline and fields",
          "You want to change settings yourself, without a developer",
          "The platform's plan suits your budget"
        ]
      },
      {
        title: "A custom CRM suits you if",
        points: [
          "Your leads, steps or records don't fit a standard pipeline",
          "It has to work closely with your own systems",
          "You want each screen built around how your team works",
          "You'd rather not depend on a platform's add-ons for key features"
        ]
      }
    ],
    faqs: [
      {
        question: "Can you work with the CRM we already use?",
        answer:
          "Yes. We set up and customise existing CRMs, or build a custom one. What we can connect depends on the access and permissions each platform allows, which we confirm with you before work starts."
      },
      {
        question: "Which tools can you connect to the CRM?",
        answer:
          "Messaging, payment and business tools, including WhatsApp, where each platform allows the access the work needs. Integrations are confirmed for each project; a listed service does not mean an existing integration."
      },
      {
        question: "What does it cost?",
        answer:
          "Our fee is confirmed once the scope is agreed, and the Studio's Ways to work page explains how. Messaging and API usage, such as WhatsApp charges, and third-party subscriptions, including a CRM platform's own plan, are paid separately."
      },
      {
        question: "Can I try a CRM you've built?",
        answer:
          "Yes. The Lead pipeline sample build runs in your browser: add a lead, move it along the board and clear today's follow-ups. Its records are made up."
      }
    ],
    sample: { name: "Lead pipeline", href: "/showcase/crm" }
  }
];

export function comparisonsFor(section: ShowcaseSectionId) {
  return comparisonPages.filter((page) => page.section === section);
}

export function findComparison(slug: string) {
  const page = comparisonPages.find((item) => item.slug === slug);
  if (!page) throw new Error(`Unknown comparison: ${slug}`);
  return page;
}
