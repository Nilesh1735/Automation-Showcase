# AgentNine Studio Automation Showcase

The Automation Showcase of AgentNine Studio (agentninestudio.com): AI assistants, CRM and lead follow-up, and workflow automation the Studio has built, each one ready to try live. It matches the Studio's "AI, CRM and workflow automation" service and is planned for `automation.agentninestudio.com`. From the team behind AgentNine; AgentNine itself (agentnine.pro) is a separate product.

It is the second showcase. The first, the Websites Showcase, lives in `Nilesh1735/ECOM` (`apps/web`); this one copies its design, components and structure, and is hosted on Cloudflare Pages as a static site with a few Pages Functions.

## Run it

Requirements: Node.js 20.9 or later (`.nvmrc` pins 24) and npm.

```sh
npm install
npm run dev            # http://localhost:3003, pages only (no sample admin sign-in)
npm run build          # static export to out/, then writes _headers and _redirects
npm start              # wrangler pages dev on http://127.0.0.1:3003: the real thing, Functions included
```

To try the sample admins locally, create a `.dev.vars` file (gitignored) with your own `SAMPLE_ADMIN_ID` and `SAMPLE_ADMIN_PASSWORD` (16+ characters), then `npm run build && npm start`.

| Script              | What it does                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Next.js development server on port 3003. Pages Functions don't run here.                                                                                                                                      |
| `npm run build`     | Static export to `out/`. `postbuild` (`scripts/write-cloudflare-files.mjs`) then writes `out/_headers` and `out/_redirects` and flattens Next.js prefetch files so Cloudflare serves them.                    |
| `npm start`         | `wrangler pages dev` on `out/` and `functions/`, port 3003, the same way Cloudflare runs it.                                                                                                                  |
| `npm run lint`      | Biome lint and format check. `npm run format` rewrites formatting.                                                                                                                                            |
| `npm run typecheck` | Generates route types, then runs TypeScript in strict mode.                                                                                                                                                   |
| `npm test`          | Unit tests (Vitest): the data and copy rules, the sample builds' logic, the environment check, and the sample admin sign-in and panel guard.                                                                  |
| `npm run test:e2e`  | End-to-end and accessibility tests (Playwright and axe) against `npm start`. Run `npm run build` first and have a `.dev.vars`; it starts wrangler itself. First time only: `npx playwright install chromium`. |

Other scripts: `node scripts/capture-sample-shots.mjs` recaptures the sample build screenshots, and `node scripts/screenshots.mjs` takes full-page screenshots of every page at 1440 and 390 wide (both need `npm start` running).

## Environment variables

| Variable                                             | Where                                     | Purpose                                                                                                                                                                                                                   |
| ---------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                               | Build (plain variable), production branch | Public origin for canonical links, share images, robots.txt, sitemap.xml, llms.txt and structured data: `https://automation.agentninestudio.com`. A production build without it stops with a message naming the variable. |
| `SAMPLE_ADMIN_ID`, `SAMPLE_ADMIN_PASSWORD`           | Functions (encrypted)                     | Sign-in for the sample admins. Set both. With either missing, or a password under 16 characters, sign-in stays off and says so.                                                                                           |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Functions (encrypted), optional           | Shares the wrong-tries count across Cloudflare locations. Without them each worker counts on its own.                                                                                                                     |

`lib/env.ts` checks the build variable from `next.config.ts`. The production rules apply on Cloudflare's `main` branch (`CF_PAGES=1`, `CF_PAGES_BRANCH=main`) or anywhere with `REQUIRE_PRODUCTION_ENV=1`. The sample admin values are read only by the Functions and never reach the build, pages or browser code; an end-to-end test checks `out/` for them.

## The data file

Every entry lives in one server-only file, `lib/showcase.ts`. Each has: `slug`, `name`, `section`, `label`, a one-line `description`, a `screenshot`, the `addressBar` text, `liveUrl`, `kind` (`site` or `sample-build`), `needsSignIn`, `tryLive` and `builtWith` (for the builds tables), `builtByFounder` and `public`.

Rules:

- Only `public: true` entries appear on pages, in the sitemap, llms.txt, structured data and links.
- Give a non-public entry a slug that doesn't name the client. Its name never reaches a public page or browser code (an end-to-end test checks the built bundles).
- A section (AI assistants, CRM and lead follow-up, Workflow automation) shows only while it has a public entry, and then has its own page (`/ai-assistants`, `/crm`, `/workflow-automation`). No empty sections, placeholders or "coming soon".
- The home page shows up to 3 cards per section, in file order, with a "See all" button when there are more.

Labels, one per card:

- **Our own site**: a real, live tool the team built for itself.
- **Client site**: built for a client. Keep `public: false` until the client signs and agrees to be shown.
- **Sample build**: made up to show what's possible. It runs in the visitor's browser and its pages carry the notice "Sample build by AgentNine Studio · The conversations and records aren't real".

### Add an entry

1. Take a screenshot of the top of the tool's home page at 1440×900 (2× density), hide floating widgets and cookie banners, and save it as a 1600×1000 webp in `assets/work/`. Give a recaptured image a new file name.
2. Import it in `lib/showcase.ts` and add one object to `showcaseEntries`. Take the one line from the tool's own site; don't invent features, prices, ratings, users, client names or results.
3. Set `needsSignIn: true` if a visitor can't use it without an account. The card then adds "Sign-in needed. Ask us on WhatsApp for access."
4. Give its page a date in `lib/page-dates.ts` and add it to `knownPublicPaths` in `e2e/site.spec.ts`.
5. Run the checks below.

## The sample builds

Four in-browser builds for one made-up home-repair and AC service business, at `/showcase/<slug>`:

- **Service chat assistant** (`assistant`): a chat that answers from 12 approved answers, with quick replies, and hands over to the team when asked or when it has no approved answer.
- **Lead pipeline** (`crm`): leads move through New, Contacted, Visit booked, Won or Lost with buttons; sources Website form and WhatsApp; follow-up reminders; a form to add leads.
- **SyncNine** (`syncnine`): WhatsApp, Instagram and Facebook chats and comments in one inbox, with keyword auto-replies, WhatsApp templates, campaigns, forms (flows), opening hours and an away message, plus posts to Instagram and Facebook from one form and a content calendar. Leads come in from completed forms, keyword rules, lead links with QR codes, ads that open WhatsApp and the team, and move through five stages with follow-up dates (`lib/samples/social-leads.ts`). Brand collabs invites up to three accounts to an Instagram post and answers invites from others (`lib/samples/social-collabs.ts`). After 24 hours without a customer message, only an approved WhatsApp template can be sent.
- **Enquiry workflow** (`workflow`): an enquiry runs through capture, an area and urgency check, a CRM entry and a scheduled follow-up, with a log. Its leads land in the lead pipeline.

The logic is in `lib/samples/` and the screens in `components/samples/`. Data uses neutral names (Customer 1, Lead 004), no prices, and lives in the visitor's own browser under `automation-showcase:assistant:v1`, `automation-showcase:crm:v1`, `automation-showcase:syncnine:v1` and `automation-showcase:workflow:v1`. Each build has a Reset button. Damaged or old data is replaced with the starting data; if the browser blocks storage, the build still works and says changes won't be kept.

### Sample admins

Each sample build has an admin at `/showcase/<slug>/admin/panel` (assistant: inbox, approved answers, settings; lead pipeline: settings, team, activity; SyncNine: team, saved replies, activity; workflow: rules, run history). Admin edits change the sample in the same browser.

Pages Functions guard them (`functions/`):

- `functions/api/sample-admin/sign-in.ts` checks `SAMPLE_ADMIN_ID` and `SAMPLE_ADMIN_PASSWORD` with Web Crypto and sets `sample_admin_session`: an HMAC-signed, httpOnly, secure, `SameSite=Lax` cookie for 8 hours, scoped to `/showcase`. Five wrong tries from one address pause sign-in for 15 minutes (shared through Upstash when set). Changing the password signs everyone out.
- `functions/_middleware.ts` runs on every request and, after normalising the path (letter case, doubled slashes, %-escapes), sends anyone without a session from the panel, and its page data and prefetch files, to the sign-in page, and serves the panel with `Cache-Control: private, no-store`.
- `functions/api/sample-admin/sign-out.ts` clears the cookie.

The sign-in page says "Sign in with the details we gave you" and links to WhatsApp. The details are shared with prospects on a call and never appear in code, pages, docs, tests or logs.

## Pages

- `/`: hero, each visible section with its cards, the Studio's other services, the red closing band and the dark footer.
- `/ai-assistants`, `/crm`, `/workflow-automation`: a section's own page.
- `/showcase/<slug>`: a sample build, with its notice bar and notes on what a real build adds.
- `/showcase/<slug>/admin` (sign-in, noindex) and `/showcase/<slug>/admin/panel` (signed in only, noindex).
- Redirects (301): `/terms` and `/privacy` to agentninestudio.com; `/showcase`, `/builds` and `/builds/*` to `/`.
- `/crm/existing-or-custom-crm`: a comparison page, "Your existing CRM or a custom CRM?" (`lib/comparison-pages.ts`, `components/ComparisonPage.tsx`), linked from `/crm`.
- `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/manifest.webmanifest`, the share image at `/opengraph-image`, and a 404 page in the same design.

## Search, AI answers and security

- Every public page has its own title (ending "| AgentNine Studio"), description, canonical link, Open Graph and Twitter tags.
- Structured data (`lib/structured-data.tsx`): on every public page, the Studio's Organization (founder, employees, Varanasi address, `areaServed: "Worldwide"`), the WebSite and two Person entries, using the main site's `@id`s; then an ItemList of the entries on the home and section pages, a BreadcrumbList on inner pages, and WebPage and FAQPage on comparison pages. The team comes from `lib/studio-team.ts`, copied from the Studio site. No ratings, reviews, prices or offers.
- Each page's sitemap date is in `lib/page-dates.ts`; `tests/page-dates.test.ts` fails when a page has no date or a date has no page.
- Security headers on every response (`scripts/cloudflare-routes.mjs`, written to `out/_headers`): a Content-Security-Policy that allows only this site, plus Google Analytics and Meta hosts when their IDs are set (`frame-ancestors 'none'`, `object-src 'none'`, `connect-src 'self'`), Strict-Transport-Security, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin` and a Permissions-Policy that turns off camera, microphone, geolocation and payment.
  - The CSP allows `'unsafe-inline'` for scripts because the pages are static: Next.js writes its page data into inline scripts. Nothing renders visitor input as HTML.
- Google Analytics and the Meta Pixel load only after Accept on the cookie message (`components/Analytics.tsx`). What the site stores is listed in [PRODUCT.md](PRODUCT.md#privacy).

## Deploy

Cloudflare Pages: build command `npm run build`, output directory `out`. See [GO-LIVE-CLOUDFLARE.md](GO-LIVE-CLOUDFLARE.md). `wrangler.toml` pins the project name, output directory, compatibility date, `NEXT_PUBLIC_SITE_URL` and the two tracking IDs (Cloudflare ignores plain-text variables set in the dashboard while that file exists); wrangler 4.170.0 is pinned in `package.json`.

### TableNine (`tablenine/`)

TableNine, the QR ordering, billing and stock app for restaurants, cafes and hotels, is a separate Next.js app with its own packages, database (Supabase) and server. It is not part of the static export: the showcase's typecheck and lint skip the folder. It runs as its own Cloudflare Worker, `tablenine-demo`, at `tablenine.automation.agentninestudio.com`, built from this repo with the root directory set to `tablenine`. Setup, settings and secrets are in [tablenine/README.md](tablenine/README.md#live-demo-on-cloudflare).

The Worker builds from `main` (Worker settings, Builds), so merging a change to `tablenine/` redeploys it.

The folder is a squashed copy of the standalone TableNine repo. Update it with `git subtree pull --prefix=tablenine <tablenine repo> master --squash`.

### SyncNine (`syncnine/`) and SyncNine Console (`syncnine-console/`)

SyncNine, the Instagram, Facebook and WhatsApp inbox with leads and brand collabs, and SyncNine Console, its subscriptions and UPI billing panel, are two more separate Next.js apps, each with its own packages and Cloudflare Worker. Their data is on Cloudflare too: a database and a file store per client. The showcase's typecheck and lint skip both folders. SyncNine runs as the Worker `syncnine` at `syncnine.automation.agentninestudio.com`; the console as `syncnine-console` at `console.automation.agentninestudio.com`. Setup, settings and secrets are in [syncnine/README.md](syncnine/README.md) and [syncnine-console/README.md](syncnine-console/README.md).

No Cloudflare build is connected to these folders, so merging here does not redeploy them. Both are deployed with `npm run deploy` in their folders.

Each folder is a squashed copy of its standalone repo. Update with `git subtree pull --prefix=syncnine <syncnine repo> main --squash` (and the same with `--prefix=syncnine-console`).

## Checks before handing over

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e` all pass. CI (`.github/workflows/ci.yml`) runs them on every push, with throwaway sample admin values made for each run, plus `npm audit` and a gitleaks secret scan.

## Design

Follows the AgentNine Studio design system through the Websites Showcase's styles, ported into `app/globals.css`. See [DESIGN.md](DESIGN.md).

## Assets and licences

- `assets/work/omnicrew-home-v2.webp`, `assets/work/lumanguide-home-v2.webp`: the team's own captures of its live tools, from the Studio site (`Nilesh1735/testans`, `public/work`).
- `assets/work/tablenine-menu-v1.webp`: the team's own capture of TableNine's live menu page (Table 1, two items in the order).
- `assets/work/sample-*-v1.webp`: captures of this site's own sample builds (`scripts/capture-sample-shots.mjs`).
- `public/agentnine-studio-mark.svg`, `public/agentnine-studio-mark-tile.svg`, `app/icon.png`, `app/apple-icon.png`: the Studio mark and icons, from the Websites Showcase.
- `app/fonts/schibsted-grotesk-latin-wght-normal.woff2` (pages, through `next/font/local`) and `assets/og/schibsted-grotesk-latin-600-normal.woff` (share images): Schibsted Grotesk, SIL Open Font License 1.1, with `SCHIBSTED-GROTESK-LICENSE.txt` beside each copy. Copied from the Studio site (`Nilesh1735/testans`). Its licence is also in `/third-party-notices.txt`.
