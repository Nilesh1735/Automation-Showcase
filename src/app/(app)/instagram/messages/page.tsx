import type { Metadata } from "next";
import { InboxPage } from "@/components/inbox/InboxPage";

export const metadata: Metadata = { title: "Instagram direct messages" };

export default function Page(props: PageProps<"/instagram/messages">) {
  return <InboxPage channel="instagram" searchParams={props.searchParams} />;
}
