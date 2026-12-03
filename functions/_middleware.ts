import { type Context, hasSession, isSampleSlug } from "./_shared/sample-admin";

/**
 * Guards the sample admins. Runs for every request, because the static file server also answers paths that differ
 * from the file name (another letter case, doubled slashes, %-escapes), so a guard on /showcase/* alone can be
 * walked around. The path is normalised the same way before it is checked.
 * - The admin panel (/showcase/<slug>/admin/panel), its page data and its prefetch files (whose names contain
 *   "admin.panel" or "admin/panel") are served only with a valid session; without one the visitor goes to the
 *   sign-in page.
 * - The sign-in page sends a visitor who is already signed in straight to the panel.
 */
export function normalisedPath(pathname: string) {
  let path = pathname;
  for (let round = 0; round < 3; round++) {
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      break;
    }
    if (decoded === path) break;
    path = decoded;
  }
  return path
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/\/\.(?=\/|$)/g, "")
    .toLowerCase();
}

export async function onRequest({ request, env, next }: Context): Promise<Response> {
  const pathname = normalisedPath(new URL(request.url).pathname);
  if (!pathname.startsWith("/showcase/")) return next();
  const slug = pathname.match(/^\/showcase\/([^/.]+)/)?.[1];
  if (!isSampleSlug(slug)) return next();

  const isPanel = /admin[/.]panel/.test(pathname);
  const isSignIn = pathname === `/showcase/${slug}/admin` || pathname === `/showcase/${slug}/admin/`;
  if (!isPanel && !isSignIn) return next();

  const signedIn = await hasSession(request, env);
  if (isPanel && !signedIn) {
    return new Response(null, { status: 302, headers: { Location: `/showcase/${slug}/admin`, "Cache-Control": "no-store" } });
  }
  if (isSignIn && signedIn) {
    return new Response(null, { status: 302, headers: { Location: `/showcase/${slug}/admin/panel`, "Cache-Control": "no-store" } });
  }

  const response = await next();
  if (!isPanel) return response;
  // The panel is per visitor: never cache it anywhere.
  const fresh = new Response(response.body, response);
  fresh.headers.set("Cache-Control", "private, no-store");
  return fresh;
}
