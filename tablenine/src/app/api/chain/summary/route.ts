import { chainRequestAllowed, localSummary } from "@/lib/chain";
import { chainPeriodFrom } from "@/lib/chain-report";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/**
 * This outlet's sums for the owner's chain view, read by another outlet of the same chain. Needs the chain's shared
 * secret; without CHAIN_SECRET set it answers 404 like any unknown address. Sums only, no guest details.
 */
export async function GET(request: Request) {
  if (!chainRequestAllowed(request)) return Response.json({ error: "Not found" }, { status: 404, headers });
  const days = chainPeriodFrom(new URL(request.url).searchParams.get("days"));
  try {
    return Response.json(await localSummary(days), { headers });
  } catch {
    return Response.json({ error: "Couldn't load this outlet's numbers." }, { status: 500, headers });
  }
}
