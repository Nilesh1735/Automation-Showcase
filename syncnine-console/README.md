# SyncNine Console

Where AgentNine Studio sells SyncNine as a subscription: every client, their status, payment links paid by UPI, and the check each client's SyncNine makes every hour. It runs on Cloudflare alone: a Worker, with one SQLite Durable Object for its database. Live at https://console.automation.agentninestudio.com.

## How charging works

- One plan (Basic by default), billed monthly or yearly per client. Prices are set in Settings by the owner; no link can be made for a billing until its price is set. A new console starts at ₹3,499 a month with no yearly price.
- The launch offer takes a percent off the monthly price for a set number of clients: 20% for 20 clients to start with, so ₹2,799 a month (rounded down to a whole rupee). Tick it when you add a client or on their page. They keep it until their subscription is cancelled, which opens the place for someone else. The database refuses a client past the last place. The owner changes the percent and the number of places in Settings.
- The pay page, the WhatsApp message and the receipt show the full price and the discount. A link keeps the amount it was made with.
- On a client's page, "New payment link" makes a link for their next period. Send it on WhatsApp or copy it.
- The client opens the link, scans the UPI QR (or taps "Open UPI app" on a phone) and pays the UPI ID in Settings, then enters the 12-digit UPI reference and presses "I've paid".
- You check the reference in your UPI app and press "Mark paid". Their SyncNine opens at once. Their paid time moves on by one period from where it ended (or from today if it lapsed beyond the grace days).
- Clients pay Meta's WhatsApp charges themselves, in their own Meta account.

Personal UPI limits: there's no automatic monthly charge and no payment notification, so each renewal is a link the client pays and you confirm by hand. Banks may limit business volumes on a personal UPI ID; a business UPI ID can replace it in Settings without code changes.

## Statuses

From the later of "Free until" and "Paid until", with Reminder and Grace days from Settings: Free period, Active, Due soon (within the reminder days), Overdue (within the grace days, SyncNine still works), Expired (SyncNine paused), Not paid yet (SyncNine paused), plus Paused and Cancelled set by hand.

## Setup

1. Set up SyncNine first (its README, "Deploy on Cloudflare Workers"). `npm run set-keys`, here, sets the keys of both.
2. `npm run deploy`. It builds, puts the new version live, checks the sign-in page and the database, and puts the version before back if they fail for about 4 minutes.
3. `npm run sign-in-link`, with your email, name and the role `owner`. It prints a link for choosing your password. This also makes the database, so until then the Console is empty.
4. In Settings, enter the UPI ID payments go to. No payment link can be made without it.

- **Settings** are in `wrangler.jsonc`: the Worker name, the custom domain, `SITE_URL` and `SYNCNINE_URL`.
- The one secret, `STUDIO_KEY`, is the same as SyncNine's. It signs sign-ins, opens SyncNine for the Console, and opens both for the backup and sign-in link tools. `npm run set-keys -- --new` changes it, and everyone signs in to the Console again.
- **Table changes** go at the end of `migrations` in `src/lib/db/schema.ts`; never change one that has been live. The database applies them when it's next opened.
- Someone new on the team, or who forgot their password: `npm run sign-in-link` again.
- Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the upload.

## Making a client's SyncNine

On the client's page, press "Make their SyncNine". It needs their name and email. SyncNine makes their workspace, and the page shows a link for them to choose a password, with a button that sends it on WhatsApp. The link works once, for two days; "New sign-in link" makes another. An email can sign in to one SyncNine only.

To show SyncNine to people, make one for the Studio the same way: a client named after the Studio, with a "Free until" date far ahead.

## Backups

- **By itself:** Cloudflare keeps 30 days of the database's history. `npm run backup -- --go-back console "2026-12-27T10:00:00+05:30"` takes it back to that moment and prints the command that undoes it.
- **By hand:** `npm run backup` saves every row to a folder named after the site and time in `SyncNine backups` in your user folder, or in another folder you name: `npm run backup -- "D:/Backups"`. It needs `SITE_URL` and `STUDIO_KEY` in `.env.studio`, which `npm run set-keys` writes. A backup holds customers' details, so it refuses a folder inside the code.
- **Putting one back:** `npm run backup -- --put-back "<backup folder>"`. It only fills a database that's gone, never one that's there.

## Watching a live copy

- `/api/health` answers `{"ok":true}`, or 503 with `database`.
- GitHub asks the Studio's live sites every half hour (`.github/workflows/live-check.yml`) and emails the owner when one is down or slow three times in a row.
- **Logs:** in Cloudflare, open the Worker, then Observability. Errors are kept for up to 7 days, each with an `app` and a `problem` to filter by. Visits aren't logged, and the app keeps names, numbers and message text out of what it writes. 1 in 20 visits is traced, to see where the time goes; traces may count towards the bill on Workers Paid.
- **Speed:** the Worker's Metrics page shows the usual (P50) and slowest (P90, P99) times.

## Testing

- `npm run preview`: the Console and SyncNine together on this computer, as they run on Cloudflare, with empty databases and keys of their own. It prints the addresses and a sign-in link. `npm run preview -- --build` after a change to the code.
- `npm test`: billing and licence rules, and database tests: statuses, periods, invoice numbers, the offer and its places, pay keys, the licence check and every role's access. One test keeps the files both apps share the same.
- `npm run check:queries`: every query against the tables.
- `npm run cf:build`, here and in `../syncnine`, then `npm run test:e2e`: both built apps in Cloudflare's runtime on this computer, in a real browser. A client goes from being added to making their SyncNine, paying, pausing and cancelling.
- `npm run typecheck`, `npm run build`. Lint with Biome.
