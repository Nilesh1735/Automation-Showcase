import { type NextRequest, NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { staffClient } from "@/lib/supabase/server";

/**
 * Where the reset email's link lands. It signs the person in for the reset (a one-time code from the default email,
 * or a token_hash if the email template is changed to send one), then sends them on to set a new password.
 */
function logRefused(error: { status?: number; code?: string; name: string }) {
  console.error(`TableNine: reset link refused (status ${error.status ?? "none"}, ${error.code ?? error.name})`);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code") ?? "";
  const tokenHash = params.get("token_hash") ?? "";
  const supabase = await staffClient();
  let ok = false;
  if (tokenHash && tokenHash.length <= 200 && params.get("type") === "recovery") {
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    ok = !error;
    if (error) logRefused(error);
  } else if (code && code.length <= 200) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
    if (error) logRefused(error);
  }
  return NextResponse.redirect(`${siteUrl()}${ok ? "/admin/reset" : "/admin/forgot?reason=expired"}`, 303);
}
