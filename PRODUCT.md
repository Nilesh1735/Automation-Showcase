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

Part of AgentNine Studio (agentninestudio.com), "from the team behind AgentNine". AgentNine (agentnine.pro) is a separate product. Never call the Studio a "services arm". Planned for `automation.agentninestudio.com`. The Websites Showcase (repo Nilesh1735/ECOM) is the first showcase; this is the second.

## Facts on hand (use only these)

- **OmniCrew AI** (Our own site, Workflow automation): "A multi-agent system for automating web research and lead discovery." Live at https://omnicrew-ai.vercel.app/.
- **LumanGuide** (Our own site, AI assistants): "A document-guidance application that uses retrieval to help people find relevant information." Live at https://lumanguide-app.streamlit.app/.
  - Checked 3 December 2026: it opens on a log-in panel with no guest mode, so its card keeps "Try it live ↗" and adds "Sign-in needed. Ask us on WhatsApp for access." The Streamlit app sleeps when idle, and on that day it also showed "Can't reach the backend" for its API on Render.
- **Sample builds** (one made-up home-repair and AC service business): Service chat assistant (AI assistants), Lead pipeline (CRM and lead follow-up), Enquiry workflow (Workflow automation). Neutral names (Customer 1, Lead 004), no prices.
- No testimonials, client names, user counts, prices or results. Do not invent them.
- Screenshots of the two tools are the team's own captures from the Studio site (`Nilesh1735/testans`, `public/work/*-v2.webp`).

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

No analytics, tracking, cookie banner or third-party requests. Everything the site stores:

| What                               | Where                       | When                                                              | Details                                                                                        |
| ---------------------------------- | --------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `automation-showcase:assistant:v1` | The visitor's localStorage  | After they open the Service chat assistant                        | The sample chat, approved answers and settings. Never sent anywhere. Reset clears it.          |
| `automation-showcase:crm:v1`       | The visitor's localStorage  | After they open the Lead pipeline (or a workflow run adds a lead) | The sample leads, team, settings and activity. Never sent anywhere. Reset clears it.           |
| `automation-showcase:workflow:v1`  | The visitor's localStorage  | After they open the Enquiry workflow                              | The sample rules and run history. Never sent anywhere. Reset clears it.                        |
| `sample_admin_session` cookie      | The visitor's browser       | Only after signing in to a sample admin                           | Signed session, httpOnly, secure, SameSite=Lax, path `/showcase`, 8 hours. Strictly necessary. |
| Count of wrong sign-in tries       | Server (memory, or Upstash) | Only after a wrong sign-in                                        | Keyed to a hash of the visitor's IP address, kept for 15 minutes.                              |

The listing pages store nothing. If analytics or a pixel is ever added, add a consent banner with it and load nothing before Accept, and update the Studio's privacy notice.

## Accessibility

Semantic HTML, keyboard-operable controls with visible focus, tap targets of at least 44px, WCAG AA contrast, no sideways scrolling at 320px, and reduced motion respected. axe runs on every page and every admin tab in the end-to-end tests.
