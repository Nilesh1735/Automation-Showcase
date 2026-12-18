import type { Metadata } from "next";
import { RulesPage } from "@/components/RulesPage";

export const metadata: Metadata = { title: "Instagram automation rules" };

export default function Page(props: PageProps<"/instagram/rules">) {
  return <RulesPage channel="instagram" searchParams={props.searchParams} />;
}
