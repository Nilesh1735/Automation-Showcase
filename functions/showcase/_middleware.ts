import { type Context, hasSession, isSampleSlug } from "../_shared/sample-admin";

/**
 * Guards the sample admins. Runs for every /showcase/* request before the static files are served.
 * - The admin panel (/showcase/<slug>/admin/panel), its page data and its prefetch files (whose names contain
 *   "admin.panel" or "admin/panel") are served only with a valid session; without one the visitor goes to the
 *   sign-in page.
 * - The sign-in page sends a visitor who is already signed in straight to the panel.
 */
export async function onRequest({ request, env, next }: Context): Promise<Response> {
  const { pathname } = new URL(request.url);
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
