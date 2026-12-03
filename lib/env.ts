/**
 * Build-time environment check, run from next.config.ts. Pure: it takes the environment as an argument, so the
 * unit tests can check every rule.
 *
 * "Production" means a Cloudflare Pages build of the production branch (CF_PAGES=1 and CF_PAGES_BRANCH=main), or
 * any run with REQUIRE_PRODUCTION_ENV=1. Local and CI builds use the fallbacks in lib/site.ts instead of failing.
 *
 * The sample admin sign-in (SAMPLE_ADMIN_ID, SAMPLE_ADMIN_PASSWORD) and the shared attempt counter
 * (UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN) are read by the Pages Functions at request time, not here:
 * they are never part of the build, so they can't end up in the exported files.
 */

export type EnvInput = Record<string, string | undefined>;

export function isStrictProduction(env: EnvInput) {
  return (env.CF_PAGES === "1" && env.CF_PAGES_BRANCH === "main") || env.REQUIRE_PRODUCTION_ENV === "1";
}

/** Returns a list of problems; empty when the environment is fine. */
export function checkEnv(env: EnvInput): string[] {
  const problems: string[] = [];
  const strict = isStrictProduction(env);
  const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";

  if (!siteUrl) {
    if (strict) problems.push("NEXT_PUBLIC_SITE_URL is missing. Set it to https://automation.agentninestudio.com.");
    return problems;
  }

  let url: URL | null = null;
  try {
    url = new URL(siteUrl);
  } catch {
    problems.push("NEXT_PUBLIC_SITE_URL isn't a valid URL. Use an origin such as https://automation.agentninestudio.com.");
  }
  if (url) {
    if (strict && url.protocol !== "https:") problems.push("NEXT_PUBLIC_SITE_URL must start with https:// in production.");
    if (url.pathname !== "/" || url.search || url.hash) {
      problems.push("NEXT_PUBLIC_SITE_URL must be an origin only, with no path, query or hash.");
    }
  }
  return problems;
}

/** Throws one clear error listing every problem. */
export function assertEnv(env: EnvInput) {
  const problems = checkEnv(env);
  if (problems.length > 0) {
    throw new Error(`Environment check failed:\n- ${problems.join("\n- ")}\nSee .env.example and README.md.`);
  }
}
