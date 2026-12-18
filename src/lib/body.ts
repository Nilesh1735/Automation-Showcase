/**
 * Reads a request body as text, up to `maxBytes`. Returns null when the declared or actual size is over the limit, so
 * a large body is refused without being held in memory or hashed.
 */
export async function readCappedText(request: Request, maxBytes: number): Promise<string | null> {
  const bytes = await readCappedBytes(request, maxBytes);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

/**
 * A request's or response's body as bytes, up to `maxBytes`; null when the declared or actual size is larger. The
 * body is read in pieces and dropped as soon as it passes the limit, so a huge body never fills the Worker's memory.
 */
export async function readCappedBytes(
  message: { headers: Headers; body: ReadableStream<Uint8Array> | null },
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = message.headers.get("content-length");
  if (declared !== null && !(Number(declared) <= maxBytes)) return null;
  if (!message.body) return new Uint8Array(0);
  const reader = message.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}
