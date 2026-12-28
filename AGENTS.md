# Working in this repository

## Before you start

- Read README.md, PRODUCT.md and DESIGN.md. For the look, follow the AgentNine Studio design system (DESIGN.md in Nilesh1735/testans, branch studio-preview) as already applied in the Websites Showcase (Nilesh1735/ECOM, apps/web).
- This uses Next.js 16.4 with breaking changes from older versions. Before using a Next.js API, read the matching guide in `node_modules/next/dist/docs/` and follow the installed version, not remembered conventions.
- Commit, push or deploy only when the owner says so.

## Design rules

- Match the Websites Showcase: Schibsted Grotesk only (owner, 3 December 2026; 600 for headings, tight tracking); #17181A ink, #62666D secondary, #E2E4E7 hairlines, #D51520 red; white ground; pill buttons; 20-40px card radii; browser-frame screenshots; the service bar, header, red closing band and dark footer.
- Reuse the existing components and styles in `app/globals.css`. Add no new fonts, colours, effects, gradients, glass, italic or serif accents, or eyebrow labels above headings. If something new needs a style, copy the nearest existing one.
- Use the Studio mark (`public/agentnine-studio-mark.svg`, and the tile version on dark grounds), never the agentnine.pro tile.
- Respect reduced motion. Keep tap targets at least 44px, visible keyboard focus, WCAG AA contrast and no sideways scrolling at 320px.

## Wording

- Name: "AgentNine Studio Automation Showcase" (short: "Automation Showcase").
- Visitors never see the word "demo". Buttons say "Try it live".
- Short, plain copy. No AI-sounding lines, no jargon, no em dashes.
- Don't invent features, prices, ratings, reviews, user counts, client names or results. Use only facts from each tool's own site or the owner.
- Products are "From AgentNine Studio" (owner, 28 December 2026), never "from the team behind AgentNine". Never call the Studio a "services arm".

## Data rules

- Every build lives in `lib/showcase.ts` (server-only). Only `public: true` entries appear on pages, in the sitemap, llms.txt, structured data and links.
- Unsigned clients stay `public: false`, with a slug that doesn't name them. Their names must never reach a public page or browser code.
- Never show an empty section, placeholder card or "coming soon".
- Builds that need an account say "Sign-in needed. Ask us on WhatsApp for access." instead of "Try it live".
- Sample admin details live only in `SAMPLE_ADMIN_ID` and `SAMPLE_ADMIN_PASSWORD`. Never write them into code, pages, docs, tests or logs.
- The site is a static export for Cloudflare Pages. Sample builds run in the browser at `/showcase/<slug>` (logic in `lib/samples/`), and only the Pages Functions in `functions/` read the sample admin variables. Keep the sample data neutral (Customer 1, Lead 004) with no prices.
- When entries or pages change, update that page's date in `lib/page-dates.ts` (only when its content changed) and `knownPublicPaths` in `e2e/site.spec.ts`.

## Checks before handing over

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e` all pass.
- Screenshots of changed pages at 1440 and 390 wide.
