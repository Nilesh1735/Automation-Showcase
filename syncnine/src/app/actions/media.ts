"use server";

import { requireStaff } from "@/lib/staff";
import { isKeptType, maxMediaBytes, uploadTicket } from "@/lib/storage";

/** A one-file upload link for the browser. Staff only; only kinds of file SyncNine keeps, up to 64 MB. */
export async function uploadTicketAction(mime: string, size: number) {
  await requireStaff();
  if (typeof mime !== "string" || !isKeptType(mime)) {
    return { error: "Use a JPEG, PNG or WebP photo, an MP4 or MOV video, an audio clip or a PDF." };
  }
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0 || size > maxMediaBytes) {
    return { error: "Files can be up to 64 MB." };
  }
  try {
    return await uploadTicket(mime, size);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Couldn't prepare the upload." };
  }
}
