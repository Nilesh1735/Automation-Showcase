import { NextResponse } from "next/server";
import { connectFacebookSignIn } from "@/lib/connect";
import { metaApp } from "@/lib/connections";
import { siteUrl } from "@/lib/env";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { candidateSecrets, checkState, endSignIn, facebookUserToken } from "@/lib/oauth";
import { staffWithRole } from "@/lib/staff";

/** Facebook sends the person back here with a code: exchange it, list their Pages and keep the tokens. */
export async function GET(request: Request) {
  const back = `${siteUrl()}/facebook/settings`;
  const params = new URL(request.url).searchParams;
  if (!(await staffWithRole("admin"))) return NextResponse.redirect(`${back}?error=admins-only`);
  if (!(await checkState("facebook", params.get("state")))) return endSignIn("facebook", `${back}?error=state`);
  const code = params.get("code");
  if (!code) return endSignIn("facebook", `${back}?error=cancelled`);
  const app = await metaApp();
  const clientId = app.loginConfigId ? app.loginAppId || app.appId : app.appId;
  const secrets = candidateSecrets(app.appSecret, app.instagramAppSecret);
  if (!clientId || secrets.length === 0) return endSignIn("facebook", `${back}?error=app-missing`);
  const user = await facebookUserToken(clientId, secrets, code.slice(0, 2000), "facebook");
  if (!user.ok) {
    await addLog("connect", `Facebook sign-in failed: ${explainGraphError(user.error)}`, {
      channel: "facebook",
      level: "error"
    });
    return endSignIn("facebook", `${back}?error=token`);
  }
  const outcome = await connectFacebookSignIn(user.data.token);
  return endSignIn("facebook", "error" in outcome ? `${back}?error=${outcome.error}` : `${back}?done=${outcome.done}`);
}
