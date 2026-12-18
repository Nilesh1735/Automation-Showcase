import { NextResponse } from "next/server";
import { metaApp } from "@/lib/connections";
import { siteUrl } from "@/lib/env";
import { candidateSecrets, facebookDialogUrl, instagramDialogUrl, startSignIn } from "@/lib/oauth";
import { staffWithRole } from "@/lib/staff";

/**
 * "Connect Instagram". With a Login URL saved, it's unified login: Facebook Login for Business with the Login URL's
 * app and configuration, coming back to the Instagram callback. Otherwise it's Instagram Login with the App ID from
 * Business login settings (no Facebook Page needed).
 */
export async function GET() {
  const back = `${siteUrl()}/instagram/settings`;
  if (!(await staffWithRole("admin"))) return NextResponse.redirect(`${back}?error=admins-only`);
  const app = await metaApp();
  if (candidateSecrets(app.instagramAppSecret, app.appSecret).length === 0)
    return NextResponse.redirect(`${back}?error=app-missing`);
  if (app.loginConfigId) {
    const clientId = app.loginAppId || app.appId || app.instagramAppId;
    if (!clientId) return NextResponse.redirect(`${back}?error=app-missing`);
    return startSignIn(
      "instagram",
      (state) => facebookDialogUrl(clientId, state, app.loginConfigId, "instagram"),
      "facebook"
    );
  }
  const instagramAppId = app.instagramAppId || app.appId;
  if (!instagramAppId) return NextResponse.redirect(`${back}?error=app-missing`);
  return startSignIn("instagram", (state) => instagramDialogUrl(instagramAppId, state));
}
