# SyncNine Console

Where AgentNine Studio sells SyncNine as a subscription: every client, their status, payment links paid by UPI, and the licence check each client's copy makes every hour. Live at https://console.automation.agentninestudio.com.

## How charging works

- One plan (Basic by default), billed monthly or yearly per client. Prices are set in Settings by the owner; no link can be made for a billing until its price is set. A new console starts at ₹3,499 a month with no yearly price.
- The launch offer takes a percent off the monthly price for a set number of clients: 20% for 20 clients to start with, so ₹2,799 a month (rounded down to a whole rupee). Tick it when you add a client or on their page. They keep it until their subscription is cancelled, which opens the place for someone else. The database refuses a client past the last place. The owner changes the percent and the number of places in Settings.
- The pay page, the WhatsApp message and the receipt show the full price and the discount. A link keeps the amount it was made with.
- On a client's page, "New payment link" makes a link for their next period. Send it on WhatsApp or copy it.
- The client opens the link, scans the UPI QR (or taps "Open UPI app" on a phone) and pays the UPI ID in Settings, then enters the 12-digit UPI reference and presses "I've paid".
- You check the reference in your UPI app and press "Mark paid". Their paid time moves on by one period from where it ended (or from today if it lapsed beyond the grace days).
- Clients pay Meta's WhatsApp charges themselves, in their own Meta account.

Personal UPI limits: there's no automatic monthly charge and no payment notification, so each renewal is a link the client pays and you confirm by hand. Banks may limit business volumes on a personal UPI ID; a business UPI ID can replace it in Settings without code changes.

## Statuses

From the later of "Free until" and "Paid until", with Reminder and Grace days from Settings: Free period, Active, Due soon (within the reminder days), Overdue (within the grace days, the copy still works), Expired (copy paused), Not paid yet (copy paused), plus Paused and Cancelled set by hand.

## Setup

1. Create a Supabase project for the console. The free plan allows 2 projects per organisation.
2. Run the files in `supabase/migrations/` in its SQL Editor, oldest first.
3. Add the owner: set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the terminal, then `npm run add-staff` (the password is asked for hidden).
4. Put the URL and publishable key in `.env.production`.
5. Build and deploy: `npm run cf:build`, then `OPEN_NEXT_DEPLOY=true npx wrangler deploy` (Smart App Control blocks the local workerd that `cf:deploy` starts), then `npx wrangler secret put SUPABASE_SECRET_KEY`. After the first time use `npm run deploy`: it does both, checks the sign-in page and the database, and puts the version before back if they fail for about 4 minutes.
6. Updating a console already in use: run its new migrations first, then deploy. `20261227000001_offer.sql` keeps a monthly price you have already set.
7. Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the upload.

## Connecting a client's copy

On the client's page, make a licence key (shown once; the console keeps only its hash). On their copy: `CONSOLE_URL` in `wrangler.jsonc` vars and `npx wrangler secret put LICENSE_KEY`, then deploy. See the SyncNine README, "Copies sold as a subscription".

## Backups

- **Database:** on Supabase's paid plans it is backed up every day (kept 7 days on Pro). The free plan has no backups, and pauses a project nobody uses. A copy with real customers belongs on a paid plan.
- **By hand, on any plan:** put `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env.backup`, then `npm run backup`. It saves every row to a folder named after the project and time in `SyncNine backups` in your user folder, or in another folder you name: `npm run backup -- "D:/Backups"`. It holds customers' details, so it refuses a folder inside the code.
- **Restoring:** make a new Supabase project, run the migrations, then run the backup's `restore.sql` in the SQL Editor, or with `psql` when it's large. It puts back everything or nothing, and refuses a project that already has data. Then add the staff again.
- Staff sign-ins and who handled what aren't in it, because passwords can't be copied. Rows added while a backup runs may be missed, so run it at a quiet time.

## Watching a live copy

- `/api/health` answers `{"ok":true}`, or 503 with `database`.
- GitHub asks the Studio's live sites every half hour (`.github/workflows/live-check.yml`) and emails the owner when one is down or slow three times in a row.
- **Logs:** in Cloudflare, open the Worker, then Observability. Errors are kept for up to 7 days, each with an `app` and a `problem` to filter by. Visits aren't logged, and the app keeps names, numbers and message text out of what it writes. 1 in 20 visits is traced, to see where the time goes; traces may count towards the bill on Workers Paid.
- **Speed:** the Worker's Metrics page shows the usual (P50) and slowest (P90, P99) times.

## Testing

- `npm test`: billing and licence rules, and database tests (PGlite): statuses, periods, invoice numbers, the offer and its places, pay keys, the licence check and every role's access.
- `npm run check:queries`: every Supabase query against the migrations.
- `npm run test:e2e`: signed-out checks at 1440 and 390 wide (sign-in page, guards, pay link and licence key refusal, headers).
- `npm run typecheck`, `npm run build`. Lint with Biome.
