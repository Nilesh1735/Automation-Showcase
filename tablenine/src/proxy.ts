import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { networkChecks, type RpcClient, takeHits, visitorIp } from "@/lib/limiter";
import { readStaffSession, signingKeysFor } from "@/lib/staff-session";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Matches serverActions.bodySizeLimit in next.config.ts. */
const maxActionBytes = 64 * 1024;

/**
 * Only Cloudflare's own cf-visitor header counts. Next fills in x-forwarded-proto from its internal socket, which
 * can say http for an https visit on Workers and would make every page redirect to itself.
 */
function cameOverHttp(request: NextRequest) {
  return /"scheme"\s*:\s*"http"/.test(request.headers.get("cf-visitor") ?? "");
}

/**
 * A server action call Next would refuse: from another site (the same Origin check Next makes, answered here with a
 * clean 403 instead of Next's 500), or with a body over the size limit (413).
 */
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

/**
 * A session refresh is a call to Supabase Auth, whose per-address limits all staff share, so refreshes are counted per
 * network (limiter.ts). If the limiter can't answer, the refresh is refused and the staff member signs in again.
 */
async function refreshAllowed(request: NextRequest, url: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  const ip = visitorIp((name) => request.headers.get(name));
  if (!secret || !ip) return false;
  if (limiter?.url !== url) {
    limiter = {
      url,
      client: createClient(url, secret, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      }) as unknown as RpcClient
    };
  }
  const pass = await takeHits(limiter.client, "refresh", await networkChecks(secret, "refresh", ip));
  return pass.ok;
}

/**
 * Sends plain-http visits to https and gives every page a Content-Security-Policy with a fresh nonce, which Next
 * puts on its own scripts. Before staff pages render it checks the staff session, without calling Supabase Auth
 * unless the cookie holds a real-looking session that needs refreshing (and then only within the refresh limit).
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
  const csp = contentSecurityPolicy({
    nonce,
    path,
    frameAncestors: process.env.TABLENINE_FRAME_ANCESTORS ?? "",
    dev: process.env.NODE_ENV === "development",
    turnstile: Boolean(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY)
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

  if (path.startsWith("/o/")) {
    const order = forward();
    order.headers.set("Cache-Control", "private, no-store");
    return withPolicy(order);
  }
  if (!path.startsWith("/admin")) return withPolicy(forward());

  let response = forward();
  response.headers.set("Cache-Control", "private, no-store");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || path === "/admin/login") return withPolicy(response);

  const session = readStaffSession(request.cookies.getAll(), url);
  const supabase = () =>
    createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          for (const { name, value } of items) request.cookies.set(name, value);
          response = forward();
          response.headers.set("Cache-Control", "private, no-store");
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
  } else if (session.state === "stale" && (await refreshAllowed(request, url))) {
    signedIn = await claimsSub();
  }

  if (!signedIn) {
    const login = request.nextUrl.clone();
    login.pathname = "/admin/login";
    login.search = "";
    const redirect = NextResponse.redirect(login);
    if (session.state === "junk") for (const name of session.cookies) redirect.cookies.delete(name);
    return redirect;
  }
  return withPolicy(response);
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image|menu/[^/]+\\.svg$|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$).*)"]
};
