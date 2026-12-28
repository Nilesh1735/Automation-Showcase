import { hmacSha256Hex, safeEqual } from "@/lib/crypto";

/**
 * Stored files are private: every address carries a signature and an end time. worker.ts answers /api/files itself, so
 * a 64 MB video streams through without being held in memory; `next dev` uses the route of the same name.
 */
export type Range = { offset: number; length?: number } | { suffix: number };
export type StoredFile = { body: ReadableStream<Uint8Array>; size: number; type: string; from: number; length: number };
export type FileStore = {
  /** False when there's already a file with that name: nothing is ever replaced. */
  put(name: string, body: ReadableStream | Blob, type: string, size: number): Promise<boolean>;
  get(name: string, range?: Range): Promise<StoredFile | null>;
  /** Names starting with `prefix`, up to 1000 at a time. */
  list(prefix: string, cursor?: string): Promise<{ files: { name: string; size: number }[]; next: string | null }>;
};

/** What browsers may show in place. Anything else is only ever downloaded. */
const shown =
  /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime|3gpp)|audio\/(ogg|mpeg|aac|mp4|amr)|application\/pdf)$/;
const namePattern = /^[a-z0-9]{1,40}\/[a-zA-Z0-9/_-]{1,150}\.[a-z0-9]{2,5}$/;
const prefix = "/api/files/";

type Upload = { size: number; type: string };
const readText = (name: string, until: number) => `GET|${name}|${until}`;
const uploadText = (name: string, until: number, { size, type }: Upload) => `PUT|${name}|${until}|${size}|${type}`;

/** An address that shows one file for `seconds`. `secret` is signingKey("file"). */
export async function fileAddress(secret: string, name: string, seconds: number, now = Date.now()) {
  // Rounded up to 5 minutes, so a page opened twice gets the same address and the browser keeps the file.
  const until = Math.ceil((now / 1000 + seconds) / 300) * 300;
  return `${prefix}${name}?until=${until}&key=${await hmacSha256Hex(secret, readText(name, until))}`;
}

/** An address that takes one upload of exactly this size and type, for 10 minutes. */
export async function uploadAddress(secret: string, name: string, upload: Upload, now = Date.now()) {
  const until = Math.ceil(now / 1000) + 600;
  const key = await hmacSha256Hex(secret, uploadText(name, until, upload));
  return `${prefix}${name}?${new URLSearchParams({ until: String(until), size: String(upload.size), type: upload.type, key })}`;
}

const plain = (text: string, status: number) =>
  new Response(text, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/** "bytes=0-99", "bytes=100-" or "bytes=-100". Other forms get the whole file, as the standard allows. */
export function readRange(header: string | null): Range | undefined {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? "") ?? [];
  if (from) {
    const offset = Number(from);
    if (!to) return { offset };
    return Number(to) >= offset ? { offset, length: Number(to) - offset + 1 } : undefined;
  }
  return to ? { suffix: Number(to) } : undefined;
}

export async function answerFile(request: Request, store: FileStore, secret: string, now = Date.now()) {
  const url = new URL(request.url);
  const name = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : "";
  const until = Number(url.searchParams.get("until"));
  const key = url.searchParams.get("key") ?? "";
  if (!secret || !namePattern.test(name) || name.includes("//") || !Number.isInteger(until))
    return plain("Not found", 404);

  if (request.method === "PUT") {
    const size = Number(url.searchParams.get("size"));
    const type = url.searchParams.get("type") ?? "";
    const right = await hmacSha256Hex(secret, uploadText(name, until, { size, type }));
    if (!safeEqual(key, right) || until * 1000 < now) return plain("This upload link has ended.", 403);
    if (Number(request.headers.get("content-length")) !== size || !request.body) return plain("Wrong size", 400);
    return (await store.put(name, request.body, type, size)) ? plain("Saved", 201) : plain("Already saved", 409);
  }
  if (request.method !== "GET" && request.method !== "HEAD") return plain("Method not allowed", 405);
  if (!safeEqual(key, await hmacSha256Hex(secret, readText(name, until)))) return plain("Not found", 404);
  if (until * 1000 < now) return plain("This link has ended.", 403);
  const range = readRange(request.headers.get("range"));
  let file: StoredFile | null;
  try {
    file = await store.get(name, range);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return plain("That part of the file doesn't exist.", 416);
  }
  if (!file) return plain("Not found", 404);
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": `private, max-age=${Math.max(0, until - Math.ceil(now / 1000))}`,
    "Content-Length": String(file.length),
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Robots-Tag": "noindex"
  });
  // A file from outside can't run anything on SyncNine's own address: only known kinds are shown, the rest are saved.
  const safe = shown.test(file.type);
  headers.set("Content-Type", safe ? file.type : "application/octet-stream");
  if (!safe) headers.set("Content-Disposition", "attachment");
  if (range) headers.set("Content-Range", `bytes ${file.from}-${file.from + file.length - 1}/${file.size}`);
  if (request.method === "HEAD") {
    await file.body.cancel().catch(() => undefined);
    return new Response(null, { status: range ? 206 : 200, headers });
  }
  return new Response(file.body, { status: range ? 206 : 200, headers });
}

type FilesObject = {
  fetch(address: string, init?: RequestInit): Promise<Response>;
  list(prefix: string, cursor?: string): ReturnType<FileStore["list"]>;
};
export type FilesNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown, options?: { locationHint: string }): FilesObject;
};

/** The files on Cloudflare, each business's in an object of its own (files-object.ts), by the first part of the name. */
export function objectStore(namespace: FilesNamespace): FileStore {
  const at = (name: string) => namespace.get(namespace.idFromName(name.split("/")[0] ?? ""), { locationHint: "apac" });
  const addressOf = (name: string) => `https://files/${name}`;
  return {
    async put(name, body, type, size) {
      const headers = { "content-type": type, "x-size": String(size) };
      const { status } = await at(name).fetch(addressOf(name), { method: "PUT", body, headers });
      if (status !== 201 && status !== 409) throw new Error(`The file couldn't be kept (${status}).`);
      return status === 201;
    },
    async get(name, range) {
      const answer = await at(name).fetch(addressOf(name), {
        headers: range ? { "x-range": JSON.stringify(range) } : {}
      });
      if (answer.status === 404) return null;
      if (answer.status === 416) throw new RangeError("That part of the file doesn't exist.");
      if (!answer.ok || !answer.body) throw new Error(`The file couldn't be read (${answer.status}).`);
      const about = JSON.parse(answer.headers.get("x-file") ?? "{}") as Pick<StoredFile, "size" | "from" | "length">;
      return { ...about, body: answer.body, type: answer.headers.get("content-type") ?? "" };
    },
    list: (prefix, cursor) => at(prefix).list(prefix, cursor)
  };
}
