import type { Metadata } from "next";
import { InboxPage } from "@/components/inbox/InboxPage";

export const metadata: Metadata = { title: "Facebook messages" };

export default function Page(props: PageProps<"/facebook/messages">) {
  return <InboxPage channel="facebook" searchParams={props.searchParams} />;
}
