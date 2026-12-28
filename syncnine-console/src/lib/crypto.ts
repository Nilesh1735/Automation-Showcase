/** Web Crypto helpers that run the same on Node and Cloudflare Workers. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function hex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign"
  ]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

export async function sha256Hex(message: string) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(message)));
}

/** Compares two strings in time that doesn't depend on where they differ. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/** A random URL-safe token of `bytes` random bytes. */
export function randomToken(bytes = 24) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return toBase64Url(values);
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const normal = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normal.padEnd(Math.ceil(normal.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function aesKey(base64Key: string) {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = fromBase64(base64Key.trim());
  } catch {
    throw new Error("SYNCNINE_ENCRYPTION_KEY must be 32 random bytes in base64.");
  }
  if (raw.byteLength !== 32) throw new Error("SYNCNINE_ENCRYPTION_KEY must be 32 random bytes in base64.");
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/**
 * Seals a value with AES-256-GCM: "v1.<iv>.<ciphertext>", both base64url. `context` (the connection's kind) is bound
 * in as additional data, so a sealed WhatsApp token can't be swapped in as a Facebook one.
 */
export async function seal(value: unknown, base64Key: string, context: string) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    await aesKey(base64Key),
    encoder.encode(JSON.stringify(value))
  );
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

/** Opens a value sealed by `seal`, or returns null when the key, the context or the text don't match. */
export async function unseal<T>(text: string, base64Key: string, context: string): Promise<T | null> {
  const [version, iv, body] = text.split(".");
  if (version !== "v1" || !iv || !body) return null;
  try {
    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(iv), additionalData: encoder.encode(context) },
      await aesKey(base64Key),
      fromBase64(body)
    );
    return JSON.parse(decoder.decode(opened)) as T;
  } catch {
    return null;
  }
}
