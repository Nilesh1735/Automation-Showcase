import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { networkChecks, type RpcClient, takeHits, visitorIp } from "@/lib/limiter";
import { readStaffSession, signedByProject, signingKeysFor } from "@/lib/staff-session";
import { cookieOptions } from "@/lib/supabase/cookies";
import { timedFetch } from "@/lib/supabase/fetch";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Matches serverActions.bodySizeLimit in next.config.ts. */
const maxActionBytes = 64 * 1024;

/**
 * Paths anyone may reach: sign-in, clients' pay pages (each needs its own key), the licence check (needs a key) and the
 * health check (says only whether the console works).
 */
export function isPublicPath(path: string) {
  return (
    path === "/login" ||
    path === "/api/licence" ||
    path === "/api/health" ||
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

let limiter: { url: string; client: RpcClient } | null = null;

/** A session refresh is a call to Supabase Auth, so refreshes are counted per network. */
async function refreshAllowed(request: NextRequest, url: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  const ip = visitorIp((name) => request.headers.get(name));
  if (!secret || !ip) return false;
  if (limiter?.url !== url) {
    limiter = {
      url,
      client: createClient(url, secret, {
        global: { fetch: timedFetch },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      }) as unknown as RpcClient
    };
  }
  const pass = await takeHits(limiter.client, "refresh", await networkChecks(secret, "refresh", ip));
  return pass.ok;
}

/**
 * Sends plain-http visits to https and gives every page a Content-Security-Policy with a fresh nonce. Everything but
 * the public paths needs a staff session, checked without calling Supabase Auth unless the session needs refreshing.
 */
export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? request.nextUrl.host).replace(/:\d+$/, "");
  if (cameOverHttp(request) && !localHosts.has(host)) {
    return NextResponse.redirect(`https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }
  const refused = refuseServerAction(request);
  if (refused) return refused;

  const path = request.nextUrl.pathname;
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy({ nonce, dev: process.env.NODE_ENV === "development" });
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", csp);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
  const withPolicy = (response: NextResponse) => {
    response.headers.set("Content-Security-Policy", csp);
    return response;
  };

  let response = forward();
  if (isPublicPath(path)) return withPolicy(response);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return withPolicy(response);

  const session = readStaffSession(request.cookies.getAll(), url);
  const supabase = () =>
    createServerClient(url, key, {
      global: { fetch: timedFetch },
      cookieOptions,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          for (const { name, value } of items) request.cookies.set(name, value);
          response = forward();
          for (const { name, value, options } of items) response.cookies.set(name, value, options);
        }
      }
    });
  const claimsSub = async (jwks?: Awaited<ReturnType<typeof signingKeysFor>>) => {
    try {
      const { data } = await supabase().auth.getClaims(undefined, jwks ? { jwks } : undefined);
      return Boolean(data?.claims?.sub);
    } catch {
      return false;
    }
  };
  let signedIn = false;
  if (session.state === "fresh") {
    const jwks = await signingKeysFor(session.kid, url, key);
    if (jwks) signedIn = await claimsSub(jwks);
  } else if (session.state === "stale") {
    // A page opening preloads its links all at once. Renewing the session for each of them at the same moment used
    // up the renewal limit and sent people to the sign-in page every hour; preloads are skipped instead (the click
    // that follows renews it once).
    if (request.headers.has("next-router-prefetch") || request.headers.has("next-router-segment-prefetch")) {
      return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
    }
    const jwks = await signingKeysFor(session.kid, url, key);
    if (jwks && (await signedByProject(session.token, jwks.keys)) && (await refreshAllowed(request, url)))
      signedIn = await claimsSub();
  }

  if (!signedIn) {
    if (path.startsWith("/api/")) return new NextResponse("Sign in first", { status: 401 });
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    const redirect = NextResponse.redirect(login);
    if (session.state === "junk") for (const name of session.cookies) redirect.cookies.delete(name);
    return redirect;
  }
  return withPolicy(response);
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|agentnine-studio-mark).*)"]
};
