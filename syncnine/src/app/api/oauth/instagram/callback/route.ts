import { NextResponse } from "next/server";
import { connectFacebookSignIn, saveInstagramLogin } from "@/lib/connect";
import { metaApp } from "@/lib/connections";
import { siteUrl } from "@/lib/env";
import { addLog } from "@/lib/logs";
import { explainGraphError } from "@/lib/meta/graph";
import { candidateSecrets, checkState, endSignIn, facebookUserToken, instagramUserToken } from "@/lib/oauth";
import { staffWithRole } from "@/lib/staff";

/**
 * Meta sends the person back here with a code, from Instagram Login (a 60-day Instagram token) or from a Login URL
 * (Facebook Login for Business: the Page linked to the Instagram account, which connects both).
 */
export async function GET(request: Request) {
  const back = `${siteUrl()}/instagram/settings`;
  const params = new URL(request.url).searchParams;
  if (!(await staffWithRole("admin"))) return NextResponse.redirect(`${back}?error=admins-only`);
  const flow = await checkState("instagram", params.get("state"));
  if (!flow) return endSignIn("instagram", `${back}?error=state`);
  const code = params.get("code");
  if (!code) return endSignIn("instagram", `${back}?error=cancelled`);
  const app = await metaApp();

  if (flow === "facebook") {
    const clientId = app.loginAppId || app.appId || app.instagramAppId;
    const secrets = candidateSecrets(app.appSecret, app.instagramAppSecret);
    if (!clientId || secrets.length === 0) return endSignIn("instagram", `${back}?error=app-missing`);
    const user = await facebookUserToken(clientId, secrets, code.slice(0, 2000), "instagram");
    if (!user.ok) {
      await addLog("connect", `Sign-in with the Login URL failed: ${explainGraphError(user.error)}`, {
        channel: "instagram",
        level: "error"
      });
      return endSignIn("instagram", `${back}?error=token`);
    }
    const outcome = await connectFacebookSignIn(user.data.token, true);
    if ("done" in outcome && outcome.done === "choose-page")
      return endSignIn("instagram", `${siteUrl()}/facebook/settings?done=choose-page`);
    return endSignIn("instagram", "error" in outcome ? `${back}?error=${outcome.error}` : `${back}?done=connected`);
  }

  const instagramAppId = app.instagramAppId || app.appId;
  const secrets = candidateSecrets(app.instagramAppSecret, app.appSecret);
  if (!instagramAppId || secrets.length === 0) return endSignIn("instagram", `${back}?error=app-missing`);
  const token = await instagramUserToken(instagramAppId, secrets, code.slice(0, 2000));
  if (!token.ok) {
    await addLog("connect", `Instagram sign-in failed: ${explainGraphError(token.error)}`, {
      channel: "instagram",
      level: "error"
    });
    return endSignIn("instagram", `${back}?error=token`);
  }
  const problem = await saveInstagramLogin(token.data.token, token.data.expiresIn, token.data.permissions);
  return endSignIn("instagram", problem ? `${back}?error=subscribe` : `${back}?done=connected`);
}
