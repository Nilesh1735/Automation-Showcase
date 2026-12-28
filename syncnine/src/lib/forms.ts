/** What a form's server action answers: an error to show, or a line saying it worked, with a link to pass on if any. */
export type FormState = { error: string; done?: string; at?: number; link?: string };

export const failed = (error = "That didn't save. Please try again."): FormState => ({ error, at: Date.now() });
export const done = (message: string): FormState => ({ error: "", done: message, at: Date.now() });

/** A string field from a form, cleaned and capped. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function field(form: FormData, name: string, max = 500) {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(controlCharacters, "").trim().slice(0, max) : "";
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);

/** Files a form sends back after uploading them straight to storage (see MediaPicker). */
export type UploadedFile = { path: string; mime: string; name: string };

const uploadPath = /^uploads\/\d{4}-\d{2}\/[0-9a-f-]{36}\.[a-z0-9]{2,4}$/;
const uploadMimes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
  "audio/ogg",
  "audio/mpeg",
  "audio/aac",
  "audio/mp4",
  "application/pdf"
]);

/** The uploaded files named in a form field, checked: only paths SyncNine made and kinds it keeps. */
export function uploadedFiles(form: FormData, name = "media", max = 10): UploadedFile[] {
  const raw = form.get(name);
  if (typeof raw !== "string" || raw.length > 20_000) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const files: UploadedFile[] = [];
  for (const item of list.slice(0, max)) {
    if (!item || typeof item !== "object") continue;
    const { path, mime, name: fileName } = item as Record<string, unknown>;
    if (typeof path !== "string" || !uploadPath.test(path)) continue;
    if (typeof mime !== "string" || !uploadMimes.has(mime)) continue;
    files.push({ path, mime, name: typeof fileName === "string" ? fileName.slice(0, 120) : "file" });
  }
  return files;
}

/** True when the form was sent while a file was still uploading. */
export const stillUploading = (form: FormData) => form.get("uploading") === "1";
