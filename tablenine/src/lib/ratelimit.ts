import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";

/** Per-visitor limits, kept by Cloudflare's rate-limit bindings in wrangler.jsonc and keyed by the visitor's IP. */
const limiters = {
  code: "CODE_LIMITER",
  order: "ORDER_LIMITER",
  signIn: "SIGN_IN_LIMITER"
} as const;

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

/**
 * Whether this visitor may do one more of `kind` now. Off Cloudflare (local development, tests) there is no binding
 * and every request is allowed; the database limits still apply.
 */
export async function visitorMayContinue(kind: keyof typeof limiters): Promise<boolean> {
  let limiter: Limiter | undefined;
  try {
    const { env } = getCloudflareContext();
    limiter = (env as unknown as Record<string, Limiter | undefined>)[limiters[kind]];
  } catch {
    return true;
  }
  const ip = (await headers()).get("cf-connecting-ip");
  if (!limiter || !ip) return true;
  try {
    const { success } = await limiter.limit({ key: `${kind}:${ip}` });
    return success;
  } catch {
    return true;
  }
}
