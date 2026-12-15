# TableNine

QR ordering for restaurants and cafes. Each client gets its own copy of this app with its own Supabase project.

- Guests scan the QR code on a table, or at a counter, and order at `/t/<table code>`.
- A table marked as a pickup point (a counter) gets order numbers, "ready to collect" messages and higher per-code limits, for cafes and takeaway counters.
- Menu items can have choices (size, milk, extras), typed by staff one group per line, like `Size: Regular, Large +40`. Each choice is checked on the server and its price added.
- The tables print page prints a fold-over stand for each table or counter: the table number, the client logo (Settings, "Logo link") or name and the ordering QR on the front; "AgentNine Studio x" the client and a "Contact us on" QR to agentninestudio.com/contact on the back. A 3D preview of the stand shows on the print page and the showcase start page.
- Staff sign in at `/admin` to see orders, and managers edit the menu, tables and settings.

## Setup

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and fill in the values. `OTP_SECRET` should be a long random string.
3. Apply the database migrations:

   ```bash
   npx supabase db push --remote="$SUPABASE_DB_URL"
   ```

4. Demo copies only: load the demo menu and tables with `psql "$SUPABASE_DB_URL" -f supabase/seed.sql`, or paste `supabase/seed.sql` into the Supabase SQL editor.
5. In the Supabase dashboard, Authentication settings (the local equivalents are in `supabase/config.jsonc`):
   - Set the minimum password length to 10 (`auth.minimum_password_length`).
   - Keep the Email provider on: staff sign in with email and password, and switching the provider off stops sign-in as well as sign-up.
   - Turn sign-ups off: Authentication, Sign In / Providers, "Allow new users to sign up" off. Diners never get accounts; staff are added by the owner (`scripts/add-staff.mjs` or the Team page).
   - Either way, an account someone makes for themselves can read nothing: every database policy needs a row in `staff`, which only the owner can add. Staff accounts are created by the owner only.
   - Password reset: in URL Configuration, set the Site URL to `SITE_URL` and add `<SITE_URL>/admin/reset/link` to the Redirect URLs. Staff then use "Forgot password?" on the sign-in page. The link works in the browser that asked for it; to let it open anywhere (such as the Gmail app), change the "Reset password" email template's link to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. Supabase's built-in email only sends to the project team's own addresses, a few an hour, so set up SMTP (Authentication, Emails) before a restaurant's staff rely on it.
6. Create the first owner account:

   ```bash
   node scripts/add-staff.mjs
   ```

7. Phone checks (diners verify their number before ordering):
   - Demo: set `TABLENINE_DEMO=1` and `OTP_MODE=demo`. The code is always `123456`, it is shown on screen, and nothing is sent.
   - Live: set `OTP_MODE=whatsapp` and the `WHATSAPP_` settings. TableNine sends each code itself through Meta's WhatsApp Cloud API, using an approved authentication template with a "Copy code" button (body `{{1}}` is the code). The sending number must be a WhatsApp Business number on the Cloud API; don't register a number that is in use on personal WhatsApp.
8. Online payment (optional): put Razorpay test keys in `.env.local`. In the Razorpay dashboard add a webhook to `<SITE_URL>/api/razorpay/webhook` with the events `payment.captured` and `payment.failed`, and use its secret as `RAZORPAY_WEBHOOK_SECRET`.

## WhatsApp for each restaurant

Each restaurant sends codes from its own number, under its own Meta business, verified in the restaurant's name. Meta bills the restaurant for the messages.

1. The restaurant gets a number that is not on the WhatsApp or WhatsApp Business app (a new SIM, or a landline that can take a call for the code). Never use a staff member's personal WhatsApp number.
2. The restaurant creates a Meta Business portfolio in its legal name at business.facebook.com, adds a payment method, and adds the Studio as an admin so we can set it up.
3. The restaurant starts business verification in the portfolio's Security Centre and uploads the documents Meta asks for. Verification raises how many customers the number can message each day.
4. In that portfolio: create a Business app, add WhatsApp, add the restaurant's number, and set the display name (Meta reviews it).
5. Create the `tablenine_code` authentication template (language `en`, "Copy code" button).
6. Create a system user with access to the app and the WhatsApp account, and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.
7. In that restaurant's copy, set `OTP_MODE=whatsapp`, `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`. Until verification and template approval are done, keep `OTP_MODE=demo`.

## Live demo on Cloudflare

The demo runs as the Cloudflare Worker `tablenine-demo` at `https://tablenine.automation.agentninestudio.com`, built with OpenNext (`@opennextjs/cloudflare`). Cloudflare builds it from the repo, so `.env.local` is never part of the build. Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the uploaded code.

- `wrangler.jsonc`: the Worker name, the custom domain, and the plain settings `SITE_URL`, `TABLENINE_DEMO` and `OTP_MODE`.
- `.env.production`: public values baked into the build: the Supabase URL, the publishable key, and `FRAME_ANCESTORS` (sites allowed to show TableNine in a frame).
- Secrets, set on the Worker in the Cloudflare dashboard: `SUPABASE_SECRET_KEY` and `OTP_SECRET` (make a new one for production). Without `OTP_SECRET` the WhatsApp number check and the first-visit offer stay hidden. In Supabase, turn off "Allow new users to sign up" (Authentication, Sign In / Providers): staff accounts are made from the Team page. In Cloudflare, turn on "Always Use HTTPS" for the zone; TableNine also sends an HSTS header. Later: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and the `WHATSAPP_` settings.
- Cloudflare build settings: build command `npm run cf:build`, deploy command `npm run cf:deploy`, root directory set to this folder.

Cache Components is off in `next.config.ts`: on Cloudflare Workers it made every page hang. OpenNext also warns that `proxy.ts` support is experimental, so check the live site after each deploy: an order, staff sign-in, the kitchen board, and the QR print page. Cloudflare's local runtime doesn't start on Windows PCs that block unsigned programs, so test on the live address.

## Scripts

- `npm run dev`: start the dev server.
- `npm run build`: production build.
- `npm run cf:build` / `npm run cf:deploy`: Cloudflare build and deploy (used by Cloudflare's builds).
- `npm run typecheck`: generate route types and run TypeScript.
- `npm test`: run the unit tests.
- `npm run lint`: run Biome.

## Security follow-ups

- Content-Security-Policy: set per request in `src/proxy.ts` (built by `src/lib/csp.ts`) with a fresh nonce for scripts. It allows Razorpay Checkout's script and frames and Supabase's live updates; test a real payment once Razorpay keys are added. `next.config.ts` adds HSTS, `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options` and `Permissions-Policy`.
- Per-visitor limits are counted in the `visitor_hits` table through the `visitor_take` function (`src/lib/ratelimit.ts`). Codes and orders are counted per browser (a random `tn_browser` cookie: codes 3 a minute and 10 an hour, orders 4 and 20) and per network (an IPv4 address or IPv6 /64: codes 15 and 100, orders 20 and 150), so guests on one cafe Wi-Fi are counted one by one. Staff sign-in is per network (5 and 20). The limiter runs after the cheap checks, refused requests record nothing, and keys are keyed hashes; addresses are not stored and rows older than an hour are deleted.
- `/staff-view` (showcase only, needs `TABLENINE_DEMO=1` and `TABLENINE_STAFF_VIEW=1`): a read-only staff portal with the live kitchen board, menu and table QR codes. Guests show by initial only; notes and phone numbers are never shown.
- Abuse limits are counted in the database, not exact under heavy parallel load: 3 codes per number and 20 per table every 10 minutes, 200 codes an hour in total, and 8 orders per table every 10 minutes.
