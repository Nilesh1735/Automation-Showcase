import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { isPublicAdminPath } from "@/lib/passwordReset";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Only Cloudflare's own cf-visitor header counts. Next fills in x-forwarded-proto from its internal socket, which
 * can say http for an https visit on Workers and would make every page redirect to itself.
 */
function cameOverHttp(request: NextRequest) {
  return /"scheme"\s*:\s*"http"/.test(request.headers.get("cf-visitor") ?? "");
}

/**
 * Sends plain-http visits to https and gives every page a Content-Security-Policy with a fresh nonce, which Next
 * puts on its own scripts. Before staff pages render it also refreshes the staff session cookie, so the server
 * always sees a valid session.
 */
export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? request.nextUrl.host).replace(/:\d+$/, "");
  if (cameOverHttp(request) && !localHosts.has(host)) {
    return NextResponse.redirect(`https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }

  const path = request.nextUrl.pathname;
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy({
    nonce,
    path,
    frameAncestors: process.env.TABLENINE_FRAME_ANCESTORS ?? "",
    dev: process.env.NODE_ENV === "development"
  });
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", csp);
    return NextResponse.next({ request: { headers } });
  };
  const withPolicy = (response: NextResponse) => {
    response.headers.set("Content-Security-Policy", csp);
    return response;
  };

  if (!path.startsWith("/admin")) return withPolicy(forward());

  let response = forward();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return withPolicy(response);

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (items) => {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = forward();
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
      }
    }
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  if (!signedIn && !isPublicAdminPath(path)) {
    const login = request.nextUrl.clone();
    login.pathname = "/admin/login";
    login.search = "";
    return NextResponse.redirect(login);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return withPolicy(response);
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image|menu/[^/]+\\.svg$|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$).*)"]
};
