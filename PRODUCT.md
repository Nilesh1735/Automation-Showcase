# Product

## Platform

web

## Users

Business owners and teams deciding whether to have AgentNine Studio build an AI assistant, set up a CRM and lead follow-up, or automate a workflow. Many arrive from a WhatsApp link on a phone. The Studio's team also shares the site in sales conversations, and gives some prospects sign-in details for the sample admins.

## Product purpose

The AgentNine Studio Automation Showcase matches the Studio's "AI, CRM and workflow automation" service. Visitors open a build, try it live and message the Studio on WhatsApp. It has three sections: AI assistants, CRM and lead follow-up, and Workflow automation. A section shows only while it has a public entry.

Every card carries one label:

- **Our own site**: a real, live tool the team built for itself.
- **Client site**: built for a client; hidden until the client signs and agrees.
- **Sample build**: made up to show what's possible. It runs in the visitor's browser; its conversations and records aren't real.

## Positioning

Part of AgentNine Studio (agentninestudio.com). Products say "From AgentNine Studio", never "from the team behind AgentNine". AgentNine (agentnine.pro) is a separate product. Never call the Studio a "services arm". Planned for `automation.agentninestudio.com`. The Websites Showcase (repo Nilesh1735/ECOM) is the first showcase; this is the second.

## Facts on hand (use only these)

- **OmniCrew AI** (Our own site, Workflow automation): "A multi-agent system for automating web research and lead discovery." Live at https://omnicrew-ai.vercel.app/.
- **LumanGuide** (Our own site, AI assistants): "A document-guidance application that uses retrieval to help people find relevant information." Live at https://lumanguide-app.streamlit.app/.
  - Checked 3 December 2026: it opens on a log-in panel with no guest mode, so its card keeps "Try it live ↗" and adds "Sign-in needed. Ask us on WhatsApp for access." The Streamlit app sleeps when idle, and on that day it also showed "Can't reach the backend" for its API on Render.
- **Sample builds** (one made-up home-repair and AC service business): Service chat assistant (AI assistants), Lead pipeline and SyncNine (CRM and lead follow-up), Enquiry workflow (Workflow automation). Neutral names (Customer 1, Lead 004), no prices.
- No testimonials, client names, user counts, prices or results. Do not invent them.
- Screenshots of the two tools are the team's own captures from the Studio site (`Nilesh1735/testans`, `public/work/*-v2.webp`).

## Search and AI answers

The owner approved this SEO pass on 3 December 2026, matching the Studio site's commit `00228d5` (Nilesh1735/testans):

- **People**: Nilesh Raj (Founder & Tech Lead) and Mohd Ali Sibtain (Marketing Lead) are `Person` entries in the structured data on every public page, with the main site's `@id`s (`https://agentninestudio.com/about#nilesh-raj`, `#mohd-ali-sibtain`) and their approved profiles as `sameAs`. Names, roles and bios are copied from the Studio's `src/lib/studio-team.ts` into `lib/studio-team.ts`; never retype them. LumanGuide and OmniCrew AI name Nilesh as a creator, since he built them.
- **Location**: the city (Varanasi) appears only in the structured data (the Organization's `address` and `areaServed: "Worldwide"`), never in a hero, footer or `llms.txt`. On 6 December 2026 the owner said not to say "based in Varanasi" in the copy, so `llms.txt` says only "AgentNine Studio works with clients across India and abroad.", as the Studio site does.
- **Dates**: each public page has its own last-changed date in `lib/page-dates.ts`, taken from `git log` of its source. Change a date only when that page's content changes. A unit test fails when a sitemap page has no date or a date has no page.
- **Tables**: the home and section pages list their builds in a table: label, what it does, what you can try live and what it's built with. Built-with facts: Streamlit (LumanGuide) and CrewAI, FastAPI and React (OmniCrew AI) from the Studio's PRODUCT.md; the sample builds are Next.js and React running in the visitor's browser.
- **Comparison page**: `/crm/existing-or-custom-crm`, "Your existing CRM or a custom CRM?", written by Nilesh Raj, linked from `/crm`. It uses only the Studio's approved CRM lines (set up and customise existing CRMs or build a custom one; what can connect depends on each platform's access, confirmed before work starts; messaging, API usage and subscriptions are paid separately). It names no CRM vendors, prices or limits.
- **Price**: the Studio's one approved figure ("Most projects start from ₹15,999.") stays on the Studio site's Ways to work page. This site still shows no prices; the comparison page links to Ways to work instead.
- Every page's footer links to the Studio's service page, https://agentninestudio.com/services/ai-crm-automation. `robots.txt` lets every crawler in, AI crawlers included, and keeps out only the sample admins, `/api/` and unlisted samples.

## Contact and links

- WhatsApp: https://wa.me/918887522416 (the Studio's Indian number). The number is never shown as text.
- Terms and privacy are the Studio's (`/terms` and `/privacy` redirect to agentninestudio.com).

## Claim rules

- Say what each build actually does; label whose it is.
- Assistants answer only from approved information and hand over to a person.
- A tool named in a build is not an existing integration. WhatsApp and API usage are paid separately.
- Nothing that diagnoses, triages or assesses people.
- No claim of a WhatsApp Business API connection.
- Promise implementation and scope, not leads, revenue, rankings or results.
- Sample builds stay clearly sample data.

## Privacy

Google Analytics and the Meta Pixel, with the Studio site's IDs, load only after the visitor chooses Accept on the cookie message (owner, 7 December 2026). Before that, nothing goes to a third party. Everything the site stores:

| What                               | Where                       | When                                                              | Details                                                                                        |
| ---------------------------------- | --------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `automation-showcase:assistant:v1` | The visitor's localStorage  | After they open the Service chat assistant                        | The sample chat, approved answers and settings. Never sent anywhere. Reset clears it.          |
| `automation-showcase:crm:v1`       | The visitor's localStorage  | After they open the Lead pipeline (or a workflow run adds a lead) | The sample leads, team, settings and activity. Never sent anywhere. Reset clears it.           |
| `automation-showcase:syncnine:v1`  | The visitor's localStorage  | After they open SyncNine                                          | The sample chats, leads, rules, posts and settings. Never sent anywhere. Reset clears it.      |
| `automation-showcase:workflow:v1`  | The visitor's localStorage  | After they open the Enquiry workflow                              | The sample rules and run history. Never sent anywhere. Reset clears it.                        |
| `a9-consent`                       | The visitor's localStorage  | After they choose Accept or No thanks on the cookie message       | `granted` or `denied`. "Cookie choices" in the footer asks again.                              |
| Google Analytics and Meta cookies  | The visitor's browser       | Only after Accept                                                 | Set by Google and Meta. Covered by the Studio's privacy notice.                                |
| `sample_admin_session` cookie      | The visitor's browser       | Only after signing in to a sample admin                           | Signed session, httpOnly, secure, SameSite=Lax, path `/showcase`, 8 hours. Strictly necessary. |
| Count of wrong sign-in tries       | Server (memory, or Upstash) | Only after a wrong sign-in                                        | Keyed to a hash of the visitor's IP address, kept for 15 minutes.                              |

The listing pages store nothing until the visitor answers the cookie message. The IDs are under `[vars]` in `wrangler.toml`; a build without them (local, CI) shows no message and loads no trackers.

## Typeface

Schibsted Grotesk is the only typeface (owner, 3 December 2026). It is self-hosted, so no visitor data goes to Google, and its licence (SIL Open Font License 1.1) is listed in `/third-party-notices.txt`.

## Accessibility

Semantic HTML, keyboard-operable controls with visible focus, tap targets of at least 44px, WCAG AA contrast, no sideways scrolling at 320px, and reduced motion respected. axe runs on every page and every admin tab in the end-to-end tests.
