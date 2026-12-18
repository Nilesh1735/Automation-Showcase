import type { Metadata } from "next";
import { RulesPage } from "@/components/RulesPage";

export const metadata: Metadata = { title: "Facebook automation rules" };

export default function Page(props: PageProps<"/facebook/rules">) {
  return <RulesPage channel="facebook" searchParams={props.searchParams} />;
}
