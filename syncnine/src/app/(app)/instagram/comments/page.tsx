import type { Metadata } from "next";
import { CommentsPage } from "@/components/CommentsPage";

export const metadata: Metadata = { title: "Instagram comments" };

export default function Page(props: PageProps<"/instagram/comments">) {
  return <CommentsPage channel="instagram" searchParams={props.searchParams} />;
}
