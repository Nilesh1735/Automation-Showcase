import { ComparisonPage, comparisonMetadata } from "@/components/ComparisonPage";

export const metadata = comparisonMetadata("existing-or-custom-crm");

export default function Page() {
  return <ComparisonPage slug="existing-or-custom-crm" />;
}
