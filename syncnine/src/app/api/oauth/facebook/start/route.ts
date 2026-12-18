import { NextResponse } from "next/server";
import { metaApp } from "@/lib/connections";
import { siteUrl } from "@/lib/env";
import { candidateSecrets, facebookDialogUrl, startSignIn } from "@/lib/oauth";
import { staffWithRole } from "@/lib/staff";

/**
 * Sends an owner or admin to Facebook to approve SyncNine for their Page: with the Login URL's app and configuration
 * when one is saved (unified login), otherwise with the App ID and the permissions one by one.
 */
export async function GET() {
  const back = `${siteUrl()}/facebook/settings`;
  if (!(await staffWithRole("admin"))) return NextResponse.redirect(`${back}?error=admins-only`);
  const app = await metaApp();
  const clientId = app.loginConfigId ? app.loginAppId || app.appId : app.appId;
  if (!clientId || candidateSecrets(app.appSecret, app.instagramAppSecret).length === 0)
    return NextResponse.redirect(`${back}?error=app-missing`);
  return startSignIn("facebook", (state) => facebookDialogUrl(clientId, state, app.loginConfigId));
}
