import { DurableObject, type DurableObjectState } from "cloudflare:workers";
import { cloudflareSql } from "@/lib/db/object";
import { FileBox } from "@/lib/file-box";
import type { Range } from "@/lib/files";

declare const FixedLengthStream: { new (length: number): ReadableWritablePair<Uint8Array, Uint8Array> };

/**
 * One business's files on Cloudflare: a Durable Object beside its database, so a big file never holds up a chat. Only
 * this app's Worker can reach it, through `objectStore` in files.ts, which asks the way answered here.
 */
export class Files extends DurableObject {
  private readonly box: FileBox;

  constructor(state: DurableObjectState, env: unknown) {
    super(state, env);
    this.box = new FileBox(cloudflareSql(state.storage));
  }

  async fetch(request: Request) {
    const name = new URL(request.url).pathname.slice(1);
    if (request.method === "PUT") {
      const type = request.headers.get("content-type") ?? "";
      const size = Number(request.headers.get("x-size"));
      const saved = await this.box.put(name, request.body ?? new Blob([]), type, size);
      return new Response(null, { status: saved ? 201 : 409 });
    }
    const range = request.headers.get("x-range");
    let file: Awaited<ReturnType<FileBox["get"]>>;
    try {
      file = await this.box.get(name, range ? (JSON.parse(range) as Range) : undefined);
    } catch (error) {
      if (error instanceof RangeError) return new Response(null, { status: 416 });
      throw error;
    }
    if (!file) return new Response(null, { status: 404 });
    const { body, size, type, from, length } = file;
    // With its length known, a browser can show how far a video has loaded.
    return new Response(body.pipeThrough(new FixedLengthStream(length)), {
      headers: { "content-type": type, "x-file": JSON.stringify({ size, from, length }) }
    });
  }

  list(prefix: string, cursor?: string) {
    return this.box.list(prefix, cursor);
  }
}
