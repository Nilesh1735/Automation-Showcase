# TableNine

QR ordering, billing and stock for restaurants, cafes and hotels. Each client gets its own copy of this app with its own Supabase project.

- Guests scan the QR code on a table, or at a counter, and order at `/t/<table code>`.
- A table marked as a pickup point (a counter) gets order numbers, "ready to collect" messages and higher per-code limits, for cafes and takeaway counters.
- Menu items can have choices (size, milk, extras), typed by staff one group per line, like `Size: Regular, Large +40`. Each choice is checked on the server and its price added.
- The tables print page prints a fold-over stand for each table or counter: both sides show the table number, the client logo (Settings, "Logo link") or name and the ordering QR, so guests on either side of the table can order, with "AgentNine Studio x" the client and a small QR to agentninestudio.com/contact along the bottom. A 3D preview of the stand shows on the print page and the showcase start page.
- Staff sign in at `/admin` to see orders, and managers edit the menu, tables and settings.
- Once an order is complete, the guest sees a "Rate us on Google" button when Settings has a Google review link. Leave the link empty to hide it.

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
6. Create the first owner account:

   ```bash
   node scripts/add-staff.mjs
   ```

7. Phone checks (diners verify their number before ordering):
   - Demo: set `TABLENINE_DEMO=1` and `OTP_MODE=demo`. The code is always `123456`, it is shown on screen, and nothing is sent.
   - Live: set `OTP_MODE=whatsapp` and the `WHATSAPP_` settings. TableNine sends each code itself through Meta's WhatsApp Cloud API, using an approved authentication template with a "Copy code" button (body `{{1}}` is the code). The sending number must be a WhatsApp Business number on the Cloud API; don't register a number that is in use on personal WhatsApp.
8. Online payment (optional): put Razorpay test keys in `.env.local`. In the Razorpay dashboard add a webhook to `<SITE_URL>/api/razorpay/webhook` with the events `payment.captured` and `payment.failed`, and use its secret as `RAZORPAY_WEBHOOK_SECRET`.
9. UPI payment (optional): run the `20261216000009_upi_payments.sql` migration, then in Settings, "UPI payments", switch on "Let guests pay by UPI" and enter the restaurant's UPI ID (name@bank), the payee name and, if it has one, its GSTIN. See "UPI payments and bills" below.

## UPI payments and bills

Guests can pay by UPI beside paying at the counter and Razorpay. Each way is switched on in Settings; at least one stays on.

- At checkout, guests choose between large option cards: "Pay at the counter", "Pay now by UPI" (needs a UPI ID in Settings), and "Pay online" (only with Razorpay keys).
- After a UPI order, the order page shows the amount, a QR code of `upi://pay?pa=<UPI ID>&pn=<payee name>&am=<total>&cu=INR&tn=<name> order <number>` (made on the server), an "Open UPI app" button on phones, and "I've paid". "I've paid" moves the order to pending through a server action that checks the order's access key. The page checks every 4 seconds while it waits, for up to 15 minutes, then every 5 seconds, and stops once the order is complete or cancelled.
- The kitchen board shows "UPI, not paid yet", or a highlighted "Guest says paid" with "Mark paid". Check the money arrived in your UPI app before marking it paid: TableNine can't see UPI payments. Kitchen staff may mark an unpaid counter order, or an unpaid or pending UPI order, paid; nothing else.
- Once paid, the guest's page shows "Paid. Thank you." with how they paid; once paid and served (or collected), it shows "Order complete".
- Every order has a printable bill at `/o/<order id>/bill?k=<access key>`, linked from the order page. With a GSTIN in Settings it is titled "Tax invoice", otherwise "Bill". The tax shows as one line with the tax name from Settings.
- Guests can share the bill with "Share bill on WhatsApp". Signed-in staff see "Send bill on WhatsApp" on orders where the guest checked their number; it opens WhatsApp on the staff member's phone or computer with a short bill and its link (`/admin/bill-whatsapp/<order id>`, staff only). The public `/staff-view` never shows it.

### Bill on WhatsApp, sent by TableNine (optional)

When an order becomes paid (staff "Mark paid" for counter or UPI orders, or Razorpay's confirmation), TableNine can send the bill link to a guest who checked their WhatsApp number. It runs after the response, so marking paid never waits on it, and it logs only a failure's status, never the number or the message.

1. In the restaurant's WhatsApp Manager, create a Utility template, for example `tablenine_bill`, language `en`, with a body that takes four values in this order: `{{1}}` the restaurant's name, `{{2}}` the order number (like `#012`), `{{3}}` the total (like `₹450.50`), `{{4}}` the bill link. For example: "Thank you for visiting {{1}}. Your bill for order {{2}}, total {{3}}: {{4}}". No buttons.
2. Once Meta approves it, set `WHATSAPP_BILL_TEMPLATE` to its name and `WHATSAPP_BILL_TEMPLATE_LANGUAGE` to its language code (default `en`).
3. It needs `OTP_MODE=whatsapp` and the other `WHATSAPP_` settings. Without the template, or with `OTP_MODE=demo`, nothing is sent; staff can still use "Send bill on WhatsApp".

## Hotel rooms, billing and stock

For hotels and restaurants that take their own bills. Apply `supabase/migrations/20261219000012_room_and_cashier_values.sql`, `20261219000013_rooms_and_billing.sql` and `20261219000014_inventory.sql`, in that order.

### Rooms

- On the Tables page, add a place and choose Hotel room. Print its QR code for the room.
- At check-in, the front desk opens a stay on the Rooms page and enters the room price per night. The form starts from the default price in Settings (₹1,000 until changed). Enter 0 if rooms are billed in another system. The guest gets a 4-digit PIN.
- The guest scans the room's QR code, then either pays now (by UPI or online, if switched on) or adds the order to the room bill with the PIN. The PIN is entered once per visit.
- Five wrong PIN tries lock the PIN until the front desk makes a new one. PIN tries are also limited per network.
- At checkout, the bill shows the room (nights x price per night, plus room tax) and the food separately, with one total. Nights count by India calendar dates, at least one: in on the 19th and out on the 21st is two nights. A manager can change the nights or the price at checkout; a discount comes off the food. The front desk takes payment by cash, card or UPI, and the whole stay becomes one invoice.
- The room tax percent is set in Settings, apart from the food tax. Ask your accountant which rate applies.
- The "pay at checkout" setting in Settings turns the room bill on or off.

### Dashboard

- Owners and managers start on the Dashboard after signing in: today's takings, bills, orders and average bill; what is waiting in the kitchen, unpaid bills and rooms occupied; takings by payment mode; today's best sellers; stock running low; and the last 7 days.
- Front desk and kitchen staff start on the orders board and can't open the Dashboard.

### Outlets (chains)

Each outlet is its own copy of TableNine with its own database, menu and staff. For an owner with several outlets, the Outlets page (`/admin/chain`, owners only) shows them together: takings, bills, orders and average bill for today, 7 or 30 days, each outlet side by side with whether it is taking orders, what is in its kitchen and unpaid now and its guest rating, the payment split and best sellers across outlets, and stock running low at each.

1. Set the same `CHAIN_SECRET` (a long random string, 32+ characters) on every outlet of the chain.
2. On the outlet where the owner signs in, set `CHAIN_OUTLETS` to the other outlets: `[{"name":"Indiranagar","url":"https://indiranagar.example.com"}]`. Optionally set `OUTLET_NAME` on each outlet.
3. Apply `supabase/migrations/20261221000020_chain_summary.sql` on every outlet's database.

Each outlet answers `GET /api/chain/summary?days=1|7|30` only with `Authorization: Bearer <CHAIN_SECRET>` (otherwise 404), with sums only: no guest names or numbers. An outlet that doesn't answer is named on the page and left out of the totals.

### Roles

- **Owner** and **Manager**: everything, including the menu, settings, stock and discounts.
- **Front desk / cashier**: billing, rooms and staff orders. No menu editing, settings, stock or discounts.
- **Kitchen**: the orders board and marking dishes available or sold out.

### Billing

- Staff take orders on the Billing page for a table, counter, room or walk-in guest.
- Several orders from one place can be settled on one bill.
- Every paid bill gets a number such as `INV/26-27/00001`. The prefix is set in Settings. The financial year runs from April to March, India time.
- Managers can give a discount before tax, change a bill's payment mode, or void a bill. A voided bill keeps its number in the series. Refunds are made by hand.
- The day report and CSV export are for managers.

### Stock

- Stock items have a unit (kg, g, l, ml or pcs).
- Each dish has a recipe on the Menu page: the stock items it uses and how much.
- Stock is taken when the kitchen starts preparing an order and given back if the order is cancelled. Orders that are placed but never started take no stock.
- Purchases, wastage and stock counts are recorded per item. Each item has a low stock level.
- An item can mark its dishes sold out automatically when it runs out.

### Limits

- Recipes are per dish, not per choice. A Large uses what a Regular uses.
- One tax rate applies to all food, and one room tax rate to all room nights.
- The room bill covers room nights and food. Other charges, such as laundry, go on as staff order lines with a custom price, which only a manager can add.
- Stock can go below zero and never refuses an order by itself. Only the optional sold-out setting switches dishes off.

### Database tests

`tests/db/all-in-one.db.test.ts` runs only against a local Supabase (`npx supabase start`). Set `TABLENINE_TEST_DB_URL`, `TABLENINE_TEST_API_URL`, `TABLENINE_TEST_SECRET_KEY` and `TABLENINE_TEST_PUBLISHABLE_KEY` from the output of `npx supabase status`. Without them the test is skipped. Never point it at a live project.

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

- Table and room codes are 24 random hex characters made by the database, so changing a digit in a QR link finds no table. The demo seed's fixed codes (`de30…0001` and so on) open only when `TABLENINE_DEMO=1`, in case the seed ever reaches a client's database. A code that leaks can be replaced from the Tables page, which stops the old QR. Order pages and bills need each order's own secret key, and a room bill needs the room PIN.
- Content-Security-Policy: set per request in `src/proxy.ts` (built by `src/lib/csp.ts`) with a fresh nonce for scripts. It allows Razorpay Checkout's script and frames and Supabase's live updates; test a real payment once Razorpay keys are added. `next.config.ts` adds HSTS, `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options` and `Permissions-Policy`.
- Per-visitor limits are counted in the `visitor_hits` table through the `visitor_take` function (`src/lib/limiter.ts`, `src/lib/ratelimit.ts`). Each kind is counted per browser (a random `tn_browser` cookie), per network (an IPv4 address or IPv6 /64) and per IPv6 /48 at three times the network limit; codes and orders are also counted per table code and network, and code tries per number and network. The numbers are in `visitorLimits`, `paidCodeLimits` and `placeLimits`. The limiter runs after the cheap checks, refused requests record nothing, and keys are keyed hashes; addresses are not stored.
- If the limiter can't answer within 3 seconds, codes, code tries, staff sign-in and session refreshes are refused ("busy"), because each one costs money or touches Supabase Auth. Orders and payment steps fall back to a small per-server count, so a slow database doesn't stop a restaurant taking orders.
- `/staff-view` (showcase only, needs `TABLENINE_DEMO=1` and `TABLENINE_STAFF_VIEW=1`; no page links to it): a read-only staff portal with the live kitchen board, menu and table QR codes. Guests show by initial only; notes and phone numbers are never shown.
- Abuse limits are counted in the database, not exact under heavy parallel load: per number, 3 codes every 10 minutes (demo) or 1 a minute and 6 a day (WhatsApp); 30 codes per table (90 per counter) every 10 minutes; with WhatsApp only, `WHATSAPP_DAILY_CODE_LIMIT` codes a day for the whole site (default 300); and 15 orders per table (60 per counter) every 10 minutes, not counting cancelled orders.
- Staff sessions: `src/proxy.ts` touches Supabase Auth only on `/admin` pages (not `/admin/login`). A session cookie that isn't a well-formed Supabase session is deleted with no Auth call. A fresh session is checked against Supabase's signing keys, cached for 10 minutes. A session that needs refreshing is refreshed only within the per-network refresh limit. Server actions never refresh a session.
- Server actions from another site get a 403 and bodies over 64 KB a 413 from the proxy; `next.config.ts` also caps action bodies at 64 KB. The Razorpay webhook refuses requests without a signature header or over 64 KB before reading the rest.

## Abuse protection setup

1. Apply `supabase/migrations/20261216000010_dos_hardening.sql` before deploying the code that needs it. The new code uses limiter kinds (`verify`, `payment`, `refresh`) that the old database refuses, which would turn code checks and staff session refreshes into "busy". The old code keeps working on the new database. The migration:
   - adds those kinds, and gives `visitor_take` a 2 second lock timeout, argument checks, a per-day window, and a small, bounded delete of rows older than 25 hours on about 1 call in 50;
   - allows 15 tries per code;
   - adds `tablenine_cleanup()`, callable only with the secret key, which deletes limiter rows older than 25 hours and code records older than 2 days;
   - removes table access the publishable key never uses: all of it for signed-out visitors, and the writes signed-in staff never make.
2. Schedule the cleanup (optional; `visitor_take` already trims as it goes). In Supabase, Database, Extensions, enable `pg_cron`, then in the SQL editor:

   ```sql
   select cron.schedule('tablenine-cleanup', '*/10 * * * *', $$select public.tablenine_cleanup()$$);
   ```

3. Turnstile (optional). In Cloudflare, Turnstile, add a widget for the site's hostname in Managed mode. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` on the Worker (both as secrets is fine; the site key is read on the server). With both set, "Send code", "Place order" and staff sign-in need a passing check, the widget shows only when Cloudflare wants an interaction, and the Content-Security-Policy allows `challenges.cloudflare.com`. With either missing, nothing changes. If Cloudflare's check can't be reached, codes and sign-in are refused and orders go through.
4. `WHATSAPP_DAILY_CODE_LIMIT` (WhatsApp only): set it near the number of codes a busy day needs; above it, guests are asked to order at the counter and the server logs that the daily ceiling was reached.
5. Supabase dashboard (verify each name in the dashboard):
   - Authentication, Rate Limits: raise the token refresh and sign-in limits. Every Auth call comes from the Worker's few Cloudflare addresses, so Supabase's per-address limits are shared by all staff and by anyone sending junk.
   - Authentication, Attack Protection, CAPTCHA: leave off. TableNine signs staff in on the server, which doesn't pass a CAPTCHA token to Supabase; turning it on would stop sign-in. Use the Turnstile setting above instead.
   - Realtime, Settings, "Allow public access": leave on for now. Turning it off needs private channels and a policy on `realtime.messages`, which this code doesn't have yet.
   - Keep the spend cap on.
6. Cloudflare dashboard (verify each option on your plan): a rate-limiting rule for POST requests (excluding `/api/razorpay/webhook`) per IP, for example 8 in 10 seconds; a second rate-limiting rule for GET requests to `/api/orders/` per IP, for example 300 in 10 seconds (each open order page asks about every 5 seconds, and a hotel's guests may all share one Wi-Fi address), where your plan allows a second rule; a custom rule that blocks POST outside `/t/`, `/o/`, `/admin` and `/api/`; Bot Fight Mode is best left off, because it can challenge Razorpay's webhook and the free plan can't exempt a path; and a billing notification on Workers usage.
