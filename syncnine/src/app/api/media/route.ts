import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff";
import { signedMediaUrl } from "@/lib/storage";

/** A staff member opening a stored file: a redirect to a link that works for 5 minutes. */
export async function GET(request: Request) {
  await requireStaff();
  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!/^(?:whatsapp\/in|uploads\/\d{4}-\d{2})\/[0-9a-f-]{36}\.[a-z0-9]{2,4}$/.test(path)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const link = await signedMediaUrl(path, 300);
  return link ? NextResponse.redirect(link) : new NextResponse("Not found", { status: 404 });
}
