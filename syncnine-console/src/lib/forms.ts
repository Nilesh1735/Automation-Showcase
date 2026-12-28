/** What a form's server action answers: an error to show, or a line saying it worked, with a link to pass on if any. */
export type FormState = {
  error: string;
  done?: string;
  at?: number;
  link?: string;
  /** Opens WhatsApp with a message that has the link in it. */
  send?: string;
};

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
