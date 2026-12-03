# Legal, compliance and security review: Automation Showcase

Date: 4 December 2026. Branch: `claude/legal-security-review` (based on `claude/seo-pass`, not yet merged).
Scope: the AgentNine Studio Automation Showcase repository, its static export (`out/`) and its Pages Functions.
Line numbers refer to commit b775b03.

## Summary

| Area              | Status           | Action                                                                                                |
| ----------------- | ---------------- | ----------------------------------------------------------------------------------------------------- |
| Package licences  | Clean            | Notices file now generated at build time and linked in the footer                                     |
| Fonts             | Clean            | Schibsted Grotesk (SIL OFL 1.1), self-hosted; licence sits beside each copy and in the notices file   |
| Media             | Clean            | All screenshots, sample captures, marks and icons are the team's own; Lucide icons are ISC            |
| Trademarks        | Fixed            | Ownership line for named platforms added to the notices file                                          |
| Real names        | Decision         | Ali's bio names client brands in structured data; needs written OK (decision 3)                       |
| Sample labelling  | Clean            | Sample builds say they are samples; data is neutral (Customer 1, Lead 004), no prices                 |
| Claims            | Clean            | No figures, ratings, reviews, user counts or testimonials                                             |
| Privacy (DPDP)    | Decision         | Studio privacy notice says the sign-in cookie lasts "for that session"; it lasts 8 hours (decision 1) |
| AI disclosure     | Fixed / decision | Sample chat now says replies are automatic; LumanGuide card does not say it uses AI (decision 4)      |
| Accessibility     | Clean            | axe runs on every page in Playwright, desktop and phone                                               |
| Secrets           | Clean            | Only `.env.example` with empty values was ever committed; no secret values in `out/`                  |
| Admin sign-in     | Fixed            | Panel guard could be walked around; now normalised and run at the root                                |
| Sign-in endpoints | Fixed            | Cross-site posts and over-long fields refused                                                         |
| Security headers  | Fixed            | CSP tightened (`script-src-attr 'none'`, no `blob:` images)                                           |
| Dependencies      | Clean            | `npm audit`: 0 vulnerabilities; optional upgrades listed (decision 6)                                 |

## Findings

### High: sample admin panel served without a session (fixed)

- Evidence: before this change the guard lived in `functions/showcase/_middleware.ts` and matched the raw path. The
  static file server also answers paths that differ from the file name, so `/showcase//crm/admin/panel`,
  `/showcase/crm/admin/Panel`, `/showcase/crm/admin/%70anel`, `/Showcase/crm/admin/panel` and
  `//showcase/crm/admin/panel` all returned the panel with 200 and no cookie.
- Impact: anyone could open the sample admin panels. They hold only neutral sample data, but the sign-in is meant to
  keep them for prospects on a call.
- Fix: the guard moved to `functions/_middleware.ts`, which runs for every request. `normalisedPath`
  (`functions/_middleware.ts:12`) decodes %-escapes up to three times, folds backslashes and doubled slashes, drops
  `/./` segments and lowercases before checking (`functions/_middleware.ts:32-37`). Unit tests cover each bypass
  (`tests/sample-admin.test.ts:98-108`) and Playwright checks them against the running site.

### Medium: sign-in and sign-out accepted posts from other sites (fixed)

- Evidence: `functions/api/sample-admin/sign-in.ts` and `sign-out.ts` read any form posted to them.
- Impact: another site could sign a visitor out, or post sign-in tries that count toward the visitor's lockout.
- Fix: `isSameOrigin` (`functions/_shared/sample-admin.ts:30`) checks Origin, then Sec-Fetch-Site; both endpoints
  answer 403 otherwise (`functions/api/sample-admin/sign-in.ts:8`, `sign-out.ts:6`).

### Low: no size limit on sign-in fields (fixed)

- Evidence: `signIn` hashed whatever length it was given.
- Fix: bodies over 4096 bytes are refused (`functions/_shared/sample-admin.ts:24`, `:38-39`). IDs or passwords over
  256 characters count as a wrong try without being compared (`functions/_shared/sample-admin.ts:151`).

### Low: CSP allowed inline event handlers and blob images (fixed)

- Evidence: `scripts/cloudflare-routes.mjs` had no `script-src-attr` and allowed `blob:` in `img-src`. Nothing on the
  site uses either.
- Fix: `script-src-attr 'none'` (`scripts/cloudflare-routes.mjs:13`); `img-src 'self' data:` (`:15`). HSTS, nosniff,
  referrer policy, permissions policy and `frame-ancestors 'none'` were already in place (`:25-36`).

### Low: package and font licences not reproduced on the site (fixed)

- Evidence: the build strips licence comments from shipped JavaScript, and nothing else carried them.
- Fix: `scripts/write-third-party-notices.mjs` (ported from the Studio site) runs before every build
  (`package.json:11`). It writes `/third-party-notices.txt` with every production package's licence, the Schibsted Grotesk font
  licence and a line saying named platforms (WhatsApp, Streamlit, CrewAI, FastAPI, React, Next.js) belong to their
  owners and do not endorse the Studio. The footer links it (`components/HubChrome.tsx:150`). The generated file is
  git-ignored.

### Low: sample chat did not say it is automatic (fixed)

- Evidence: `components/samples/AssistantSample.tsx` showed the chat without saying replies are not from a person.
- Fix: the chat header says "Automatic replies from approved answers, not a person."
  (`components/samples/AssistantSample.tsx:47`).

### Low: privacy notice understates the sign-in cookie (decision 1)

- Evidence: the Studio privacy notice says the sample admin sets "one sign-in cookie for that session"
  (Nilesh1735/testans, `src/app/privacy/page.tsx:69`). The cookie lasts 8 hours
  (`functions/_shared/sample-admin.ts:15`, `:170`).
- Decision needed: change the notice to "for 8 hours", or shorten the cookie to a browser session.

### Low: real client brands named in structured data (decision 3)

- Evidence: Ali's bio names four client brands (`lib/studio-team.ts:20`) and is published as the Person description
  in JSON-LD (`lib/structured-data.tsx:29`).
- Decision needed: keep it with written OK from each brand, or drop the brand names.

### Low: LumanGuide card does not say it uses AI (decision 4)

- Evidence: `lib/showcase.ts:118` describes it as answering questions from your own files, without saying the answers
  are AI-written. It is an external tool behind a sign-in.
- Decision needed: add "AI answers" (or similar) to the description, or leave it, since the tool's own site says it.

### Low: lockout counts per worker without Upstash (decision 5)

- Evidence: `functions/_shared/sample-admin.ts:92-106`. Without `UPSTASH_REDIS_REST_URL` and
  `UPSTASH_REDIS_REST_TOKEN`, each Cloudflare worker keeps its own count, so a guesser spread across locations gets
  more than 5 tries per 15 minutes.
- Decision needed: set the two Upstash variables in Cloudflare Pages (needs an Upstash account).

### Info: visitor address falls back to X-Forwarded-For (decision 9)

- Evidence: `functions/_shared/sample-admin.ts:144`. On Cloudflare, `CF-Connecting-IP` is always set, so the fallback
  only matters off Cloudflare (local runs). No change made.

### Info: root middleware runs on every request (decision 8)

- Evidence: `functions/_middleware.ts` now runs for every path, so every page view counts as a Functions invocation.
  The free plan allows 100,000 a day.
- Decision needed: accept, or move to a paid plan if traffic nears the limit. Narrowing the route again would reopen
  the bypass.

## Checked and clean

- Licences: 26 production packages, all permissive (MIT, ISC, Apache-2.0, BSD). `sharp` (Apache-2.0 with LGPL-3.0
  libvips) and `caniuse-lite` (CC-BY-4.0) are used only at build time and are not shipped. No GSAP. Install scripts
  only in dev dependencies (esbuild, fsevents, workerd).
- Fonts: Schibsted Grotesk (owner, 3 December 2026) through `next/font/local`, self-hosted; its licence sits beside
  each copy (`app/fonts/SCHIBSTED-GROTESK-LICENSE.txt`, `assets/og/SCHIBSTED-GROTESK-LICENSE.txt`). Geist was removed.
- Secrets: the full history (5 commits) holds only `.env.example`, with empty values. The local `.dev.vars` values
  appear nowhere in history, the tree or the 133 built files in `out/`.
- Sign-in: server-side only, constant-time comparison, 5 tries then 15 minutes, cookie `HttpOnly; Secure;
  SameSite=Lax; Path=/showcase` (`functions/_shared/sample-admin.ts:170`). Admin pages are `noindex, nofollow`
  (`app/showcase/[slug]/admin/page.tsx:24`, `admin/panel/page.tsx:23`) and left out of the sitemap.
- Front end: the only `dangerouslySetInnerHTML` is JSON-LD built from our own data with `<` escaped
  (`lib/structured-data.tsx:126`). No `eval`. Every `target="_blank"` link has `rel="noopener"`.
- Unsigned clients: none named on any public page, in browser code, the sitemap, llms.txt or structured data.

## Decisions for the owner

1. Privacy notice: say the sample admin cookie lasts 8 hours, or shorten it to a browser session.
2. Studio Terms: mention the showcase sites and link this site's `/third-party-notices.txt`.
3. Ali's bio: get written OK from the four named brands, or drop their names from the bio.
4. LumanGuide card: say it gives AI answers, or leave it as is.
5. Upstash: set the two variables so the lockout is shared across Cloudflare locations.
6. Upgrades (optional, not done because they need downloads): `next` 16.4.6 to 16.5.0, `lucide-react` 0.555.0 to
   the current release.
7. Websites Showcase: probably has the same panel guard bypass; worth the same fix there.
8. Root middleware: accept that every page view is a Functions invocation.
9. X-Forwarded-For fallback: no change unless the site moves off Cloudflare.
10. Font: Geist was replaced by Schibsted Grotesk on `claude/schibsted-grotesk`; the notices file and the font lines
    above reflect the switch.

## Checks

Run in a clean LF clone (`git -c core.autocrlf=false clone`) after `npm ci`, with
`NEXT_PUBLIC_SITE_URL=https://automation.agentninestudio.com`, a throwaway `.dev.vars` and `CI=true`.

| Check                                                              | Result                                                                                                                                                                              |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                     | Pass, 80 files                                                                                                                                                                      |
| `npm run typecheck`                                                | Pass                                                                                                                                                                                |
| `npm test`                                                         | 75 of 75 pass (6 files)                                                                                                                                                             |
| `npm run build`                                                    | Pass; 133 files in `out/`, notices file written                                                                                                                                     |
| `npm audit --omit=dev --audit-level=high`                          | 0 vulnerabilities                                                                                                                                                                   |
| `npx playwright test` (desktop 1440, phone 390, axe on every page) | 156 pass; 4 phone tests passed on retry and pass first time when rerun alone (load during the parallel run)                                                                         |
| Secrets in `out/`                                                  | None of the `.dev.vars` values or variable names in any of the 133 files                                                                                                            |
| Preview at 375 px                                                  | No sideways scroll on `/showcase/assistant` or `/crm/existing-or-custom-crm`; chat disclosure and footer notices link shown; `/showcase//crm/admin/Panel` sends to the sign-in page |
