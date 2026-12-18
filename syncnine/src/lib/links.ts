/** A link from Meta (a post's permalink) shown only when it is a plain https address; anything else isn't linked. */
export function httpsLink(value: string | null | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}
