import { SectionPage, sectionPageMetadata } from "@/components/SectionPage";

// Shown only while the section has a public build (lib/showcase.ts); a 404 otherwise.
export const metadata = sectionPageMetadata("workflow-automation");

export default function Page() {
  return <SectionPage id="workflow-automation" />;
}
