import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { siteUrl } from "@/lib/env";
import { type FileStore, type FilesNamespace, fileAddress, objectStore, uploadAddress } from "@/lib/files";
import { signingKey } from "@/lib/signing";
import { currentWorkspace } from "@/lib/workspace";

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

export async function fileStore(): Promise<FileStore> {
  if (process.env.NODE_ENV !== "production") return (await import("@/lib/local-files")).localStore();
  const { FILES } = getCloudflareContext().env as unknown as { FILES?: FilesNamespace };
  if (!FILES) throw new Error("FILES isn't set up in wrangler.jsonc.");
  return objectStore(FILES);
}

/** Every business's files sit under its own id, and a path without it is all the rest of the app ever sees. */
const nameOf = async (path: string) => `${await currentWorkspace()}/${path}`;

/** Saves a file under `folder` and returns its path. */
export async function storeMedia(folder: string, blob: Blob, mime: string) {
  const path = `${folder}/${crypto.randomUUID()}.${extensionFor(mime)}`;
  const type = mime.split(";")[0]?.trim() || "application/octet-stream";
  if (!(await (await fileStore()).put(await nameOf(path), blob, type, blob.size)))
    throw new Error("Couldn't keep the file.");
  return path;
}

/** A link to a stored file that works for `seconds` (staff viewing, or Meta fetching a post's media). */
export async function signedMediaUrl(path: string, seconds = 3600) {
  return `${siteUrl()}${await fileAddress(await signingKey("file"), await nameOf(path), seconds)}`;
}

export async function signedMediaUrls(paths: string[], seconds = 3600) {
  const links = await Promise.all(paths.map(async (path) => [path, await signedMediaUrl(path, seconds)] as const));
  return new Map(links);
}

/** A stored file's bytes; null when it isn't there, "too-large" when it is over `maxBytes`. */
export async function readMedia(path: string, maxBytes = maxHeldBytes): Promise<Blob | "too-large" | null> {
  try {
    const file = await (await fileStore()).get(await nameOf(path));
    if (!file) return null;
    if (file.size > maxBytes) {
      await file.body.cancel().catch(() => undefined);
      return "too-large";
    }
    return new Blob([await new Response(file.body).arrayBuffer()], { type: file.type });
  } catch {
    return null;
  }
}

/** Where a browser may upload one file straight to storage (server actions stop at 4 MB). */
export async function uploadTicket(mime: string, size: number) {
  const month = new Date().toISOString().slice(0, 7);
  const path = `uploads/${month}/${crypto.randomUUID()}.${extensionFor(mime)}`;
  const type = mime.split(";")[0]?.trim() ?? "";
  return { path, address: await uploadAddress(await signingKey("file"), await nameOf(path), { size, type }) };
}
