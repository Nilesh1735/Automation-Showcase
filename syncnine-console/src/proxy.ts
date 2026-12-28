import { type NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { readSigned } from "@/lib/session";
import { sessionCookie, signingKey } from "@/lib/signing";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Matches serverActions.bodySizeLimit in next.config.ts. */
const maxActionBytes = 64 * 1024;

/**
 * Paths anyone may reach: the sign-in and choose-a-password pages, clients' pay pages (each needs its own key), the
 * licence check and the backup tool's calls (both need a key) and the health check (says only whether the Console
 * works).
 */
export function isPublicPath(path: string) {
  return (
    ["/login", "/password", "/api/licence", "/api/health", "/api/studio"].includes(path) ||
    /^\/pay\/[0-9a-f-]{36}(\/receipt)?$/.test(path)
  );
}

/** Only Cloudflare's own cf-visitor header counts (see TableNine's proxy for why). */
function cameOverHttp(request: NextRequest) {
  return /"scheme"\s*:\s*"http"/.test(request.headers.get("cf-visitor") ?? "");
}

/** A server action call from another site (403) or with a body over the size limit (413). */
export function refuseServerAction(request: Request) {
  if (request.method !== "POST" || !request.headers.has("next-action")) return null;
  const length = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length > maxActionBytes) return new Response("Too large", { status: 413 });
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const expected = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0]?.trim();
  let host = "";
  try {
    host = new URL(origin).host;
  } catch {
    host = "";
  }
  return host && host === expected ? null : new Response("Forbidden", { status: 403 });
}

/**
 * Sends plain-http visits to https and gives every page a Content-Security-Policy with a fresh nonce. Everything but
 * the public paths needs a sign-in cookie this app made. That costs no database call; whether the session still
 * counts is checked by every page and action (requireStaff).
 */
export async function proxy(request: NextRequest) {
  const fullHost = request.headers.get("host") ?? request.nextUrl.host;
  const host = fullHost.replace(/:\d+$/, "");
  if (cameOverHttp(request) && !localHosts.has(host)) {
    return NextResponse.redirect(`https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }
  const refused = refuseServerAction(request);
  if (refused) return refused;

  const path = request.nextUrl.pathname;
  if (!isPublicPath(path)) {
    const cookie = request.cookies.get(sessionCookie)?.value;
    if (!(await readSigned(await signingKey("session"), "session", cookie))) {
      if (path.startsWith("/api/")) return new NextResponse("Sign in first", { status: 401 });
      const login = request.nextUrl.clone();
      login.pathname = "/login";
      login.search = "";
      return NextResponse.redirect(login);
    }
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy({ nonce, host: fullHost, dev: process.env.NODE_ENV === "development" });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|agentnine-studio-mark).*)"]
};
