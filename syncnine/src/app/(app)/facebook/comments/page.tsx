import type { Metadata } from "next";
import { CommentsPage } from "@/components/CommentsPage";

export const metadata: Metadata = { title: "Facebook comments" };

export default function Page(props: PageProps<"/facebook/comments">) {
  return <CommentsPage channel="facebook" searchParams={props.searchParams} />;
}
