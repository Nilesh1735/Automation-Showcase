import "server-only";
import { readCappedBytes } from "@/lib/body";
import { serviceClient } from "@/lib/supabase/server";

const bucket = "media";

export const maxMediaBytes = 64 * 1024 * 1024;

/**
 * Files SyncNine holds in memory: files received on WhatsApp, and files it uploads to WhatsApp (chats, template
 * samples). A Worker has 128 MB, so these stay well under it. WhatsApp itself takes photos up to 5 MB and video and
 * audio up to 16 MB. Posts don't count: Meta fetches those files from a link.
 */
export const maxHeldBytes = 16 * 1024 * 1024;
export const heldLimitText = "16 MB";

/** Kinds of file SyncNine keeps, by MIME type, with the extension used in storage paths. */
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/mp4": "m4a",
  "application/pdf": "pdf"
};

export function extensionFor(mime: string) {
  return extensions[mime.split(";")[0]?.trim() ?? ""] ?? "bin";
}

export function isKeptType(mime: string) {
  return Boolean(extensions[mime.split(";")[0]?.trim() ?? ""]);
}

/** Saves a file in the private media bucket under `folder` and returns its path. */
export async function storeMedia(folder: string, blob: Blob, mime: string) {
  const path = `${folder}/${crypto.randomUUID()}.${extensionFor(mime)}`;
  const { error } = await serviceClient()
    .storage.from(bucket)
    .upload(path, blob, { contentType: mime.split(";")[0], upsert: false });
  if (error) throw new Error(`Couldn't keep the file (${error.message}).`);
  return path;
}

/** A link to a stored file that works for `seconds` (staff viewing, or Meta fetching a post's media). */
export async function signedMediaUrl(path: string, seconds = 3600) {
  const { data, error } = await serviceClient().storage.from(bucket).createSignedUrl(path, seconds);
  return error ? null : data.signedUrl;
}

export async function signedMediaUrls(paths: string[], seconds = 3600) {
  if (paths.length === 0) return new Map<string, string>();
  const { data } = await serviceClient().storage.from(bucket).createSignedUrls(paths, seconds);
  const links = new Map<string, string>();
  for (const item of data ?? []) if (item.path && item.signedUrl) links.set(item.path, item.signedUrl);
  return links;
}

export async function removeMedia(paths: string[]) {
  if (paths.length > 0) await serviceClient().storage.from(bucket).remove(paths);
}

/** A stored file's bytes; null when it isn't there, "too-large" when it is over `maxBytes`. */
export async function readMedia(path: string, maxBytes = maxHeldBytes): Promise<Blob | "too-large" | null> {
  const link = await signedMediaUrl(path, 120);
  if (!link) return null;
  try {
    const response = await fetch(link, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const bytes = await readCappedBytes(response, maxBytes);
    if (!bytes) return "too-large";
    return new Blob([bytes], { type: response.headers.get("content-type") ?? "" });
  } catch {
    return null;
  }
}

/** Where a browser may upload one file straight to storage (server actions stop at 4 MB). */
export async function uploadTicket(mime: string) {
  const month = new Date().toISOString().slice(0, 7);
  const path = `uploads/${month}/${crypto.randomUUID()}.${extensionFor(mime)}`;
  const { data, error } = await serviceClient().storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Couldn't prepare the upload (${error?.message ?? "no ticket"}).`);
  return { path: data.path, token: data.token };
}
