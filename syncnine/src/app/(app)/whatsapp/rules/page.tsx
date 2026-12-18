import type { Metadata } from "next";
import { RulesPage } from "@/components/RulesPage";

export const metadata: Metadata = { title: "WhatsApp automation rules" };

export default function Page(props: PageProps<"/whatsapp/rules">) {
  return <RulesPage channel="whatsapp" searchParams={props.searchParams} />;
}
