/**
 * Meta's ready-made Login URL for unified login (Facebook Login for Business): one Facebook sign-in that grants the
 * Page and the Instagram account linked to it. SyncNine keeps only the app and configuration it names, and builds its
 * own sign-in link from them with this copy's redirect address and a one-time state.
 */
export type LoginUrl = { appId: string | null; configId: string };

const numeric = /^\d{5,25}$/;

/** The app and configuration in a pasted Login URL (or a bare configuration ID), or what's wrong with it. */
export function readLoginUrl(text: string): LoginUrl | { error: string } {
  const value = text.trim();
  if (numeric.test(value)) return { appId: null, configId: value };
  const problem = {
    error: "Paste the Login URL from Meta. It starts with https://www.facebook.com/ and has a config_id in it."
  };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return problem;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "facebook.com" || host.endsWith(".facebook.com"))) return problem;
  if (!/^\/(v\d{1,2}\.\d\/)?dialog\/oauth\/?$/.test(url.pathname)) return problem;
  const appId = url.searchParams.get("client_id") ?? "";
  const configId = url.searchParams.get("config_id") ?? "";
  if (!numeric.test(configId)) return problem;
  if (!numeric.test(appId)) return { error: "The Login URL has no app number (client_id). Copy it again from Meta." };
  return { appId, configId };
}

/** A short Login URL to show again in the settings, from what was saved. */
export const loginUrlFor = (appId: string, configId: string) =>
  `https://www.facebook.com/dialog/oauth?client_id=${appId}&config_id=${configId}`;
