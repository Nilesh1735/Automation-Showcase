import type { Metadata } from "next";
import { InboxPage } from "@/components/inbox/InboxPage";

export const metadata: Metadata = { title: "Live chat" };

export default function Page(props: PageProps<"/whatsapp/chat">) {
  return <InboxPage channel="whatsapp" searchParams={props.searchParams} />;
}
