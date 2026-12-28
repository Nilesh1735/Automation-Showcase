import { readCappedText } from "@/lib/body";
import { CallBudgetSpent } from "@/lib/call-budget";
import { workspacePattern } from "@/lib/db/directory";
import { serviceClient } from "@/lib/db/server";
import { handleEvents } from "@/lib/inbound";
import { addLog } from "@/lib/logs";
import { parseWebhook } from "@/lib/meta/events";
import {
  isSignatureHeader,
  isVerificationRequest,
  verificationChallenge,
  verifyMetaSignature
} from "@/lib/meta/signature";
import { webhookApp, webhookAppAgain } from "@/lib/webhook-app";
import { inWorkspace } from "@/lib/workspace";

/** Meta batches up to 1000 updates in one delivery; this leaves room for that and refuses anything far larger. */
const maxWebhookBytes = 3 * 1024 * 1024;

type Params = { params: Promise<{ workspace: string }> };

/**
 * One callback address per business, for its WhatsApp, Messenger and Instagram. Meta checks it with a GET (the verify
 * token), then POSTs updates signed with the app secret. Updates are retried for up to 7 days, so every handler
 * ignores repeats. An address for a business that doesn't exist answers like one with the wrong token.
 */
export async function GET(request: Request, { params }: Params) {
  const { workspace } = await params;
  if (!workspacePattern.test(workspace)) return new Response("Forbidden", { status: 403 });
  return inWorkspace(workspace, () => verify(request));
}

export async function POST(request: Request, { params }: Params) {
  const { workspace } = await params;
  if (!workspacePattern.test(workspace)) return new Response("Invalid signature", { status: 401 });
  return inWorkspace(workspace, () => receive(request));
}

async function verify(request: Request) {
  const params = new URL(request.url).searchParams;
  if (!isVerificationRequest(params)) return new Response("Forbidden", { status: 403 });
  let challenge = verificationChallenge(params, (await webhookApp()).verifyToken ?? "");
  if (challenge === null) {
    const again = await webhookAppAgain();
    if (again) challenge = verificationChallenge(params, again.verifyToken ?? "");
  }
  if (challenge === null) return new Response("Forbidden", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

async function receive(request: Request) {
  const signature = request.headers.get("x-hub-signature-256");
  if (!isSignatureHeader(signature)) return new Response("Invalid signature", { status: 401 });
  const body = await readCappedText(request, maxWebhookBytes);
  if (body === null) return new Response("Too large", { status: 413 });
  const signedBy = async (app: Awaited<ReturnType<typeof webhookApp>>) =>
    verifyMetaSignature(body, signature, [app.appSecret ?? "", app.instagramAppSecret ?? ""]);
  let signed = await signedBy(await webhookApp());
  if (!signed) {
    const again = await webhookAppAgain();
    if (again) signed = await signedBy(again);
  }
  if (!signed) return new Response("Invalid signature", { status: 401 });
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const events = parseWebhook(payload);
  try {
    await handleEvents(events);
  } catch (error) {
    // Out of outside calls for this run: Meta sends the delivery again, and what's done is skipped then.
    if (error instanceof CallBudgetSpent) return new Response("Try again", { status: 503 });
    await addLog(
      "webhook",
      `A delivery from Meta failed: ${error instanceof Error ? error.message : "unknown error"}.`,
      {
        level: "error"
      }
    );
    // A 500 makes Meta retry; every handler ignores repeats, so that is safe.
    return new Response("Try again", { status: 500 });
  }
  await serviceClient().from("settings").update({ last_webhook_at: new Date().toISOString() }).eq("id", true);
  return new Response("OK", { status: 200 });
}
