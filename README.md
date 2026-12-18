# SyncNine Console

Where AgentNine Studio sells SyncNine as a subscription: every client, their status, payment links paid by UPI, and the licence check each client's copy makes every hour. Live at https://console.automation.agentninestudio.com.

## How charging works

- One plan (Basic by default), billed monthly or yearly per client. Prices are set in Settings by the owner; no link can be made for a billing until its price is set.
- On a client's page, "New payment link" makes a link for their next period. Send it on WhatsApp or copy it.
- The client opens the link, scans the UPI QR (or taps "Open UPI app" on a phone) and pays the UPI ID in Settings, then enters the 12-digit UPI reference and presses "I've paid".
- You check the reference in your UPI app and press "Mark paid". Their paid time moves on by one period from where it ended (or from today if it lapsed beyond the grace days).
- Clients pay Meta's WhatsApp charges themselves, in their own Meta account.

Personal UPI limits: there's no automatic monthly charge and no payment notification, so each renewal is a link the client pays and you confirm by hand. Banks may limit business volumes on a personal UPI ID; a business UPI ID can replace it in Settings without code changes.

## Statuses

From the later of "Free until" and "Paid until", with Reminder and Grace days from Settings: Free period, Active, Due soon (within the reminder days), Overdue (within the grace days, the copy still works), Expired (copy paused), Not paid yet (copy paused), plus Paused and Cancelled set by hand.

## Setup

1. Create a Supabase project for the console. The free plan allows 2 projects per organisation.
2. Run `supabase/migrations/20261218000001_console.sql` in its SQL Editor.
3. Add the owner: set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the terminal, then `npm run add-staff` (the password is asked for hidden).
4. Put the URL and publishable key in `.env.production`.
5. Build and deploy: `npm run cf:build`, then `OPEN_NEXT_DEPLOY=true npx wrangler deploy` (Smart App Control blocks the local workerd that `cf:deploy` starts), then `npx wrangler secret put SUPABASE_SECRET_KEY`.
6. Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the upload.

## Connecting a client's copy

On the client's page, make a licence key (shown once; the console keeps only its hash). On their copy: `CONSOLE_URL` in `wrangler.jsonc` vars and `npx wrangler secret put LICENSE_KEY`, then deploy. See the SyncNine README, "Copies sold as a subscription".

## Testing

- `npm test`: billing and licence rules, and database tests (PGlite): statuses, periods, invoice numbers, pay keys, the licence check and every role's access.
- `npm run check:queries`: every Supabase query against the migrations.
- `npm run test:e2e`: signed-out checks at 1440 and 390 wide (sign-in page, guards, pay link and licence key refusal, headers).
- `npm run typecheck`, `npm run build`. Lint with Biome.
