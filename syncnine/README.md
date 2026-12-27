# SyncNine

WhatsApp, Instagram and Facebook in one place for a business's team. Each client gets its own copy of this app, with its own Supabase project and its own Meta business. Same pattern as TableNine.

- **Leads:** everyone who asked about something, on one board from New to Won or Lost, with follow-up dates, notes, lead links with QR codes, and a CSV download.
- **WhatsApp:** Live Chat, Direct Message, Bulk Campaigns, Automation Rules, Templates, WhatsApp Flows, API Setup (opt-outs, away message, logs, connection checks).
- **Instagram:** Direct Messages, Comments, Content, Brand Collabs, Automation Rules, Connect & Settings.
- **Facebook:** Messages, Comments, Automation Rules, Connect & Settings.
- **Cross-post:** one post to Instagram and Facebook, now or scheduled, and the Content Calendar.
- **Team:** owner, admin and agent roles. Agents work leads, chats and comments; lead settings, setup, templates, campaigns, rules and posting are for admins.

Meta tokens and app secrets are entered in the app, sealed with AES-256-GCM (`SYNCNINE_ENCRYPTION_KEY`) and kept in `connection_secrets`, which only the server's secret key can read. They are never shown again.

## Leads

A lead is added when:

- a customer completes a WhatsApp form of the kind Lead form or Booking;
- a message or comment matches an automation rule with "Save as a lead" on (WhatsApp, Instagram or Facebook);
- a customer sends the ready message from a lead link or its QR code (Lead settings makes them; the code at the end, like `Ref K7P2M`, says which link it was);
- a customer writes after tapping an ad that opens WhatsApp (the ad's ID, link and headline are kept);
- someone on the team ticks Lead in a chat, or adds a person by hand.

One person has at most one open lead: asking again updates it, and a new one starts only after the last was won or lost. New leads get a follow-up date and, if set, a person: always the same one, or the team in turn. Someone who already handles the chat keeps the lead. All of this happens in one database function, `capture_lead`, so it stays within Cloudflare's call limit.

Everyone on the team works leads. Only owners and admins delete them, download them or change Lead settings.

## Brand collabs

Instagram, Brand Collabs invites up to 3 accounts to co-author a photo, reel or carousel, shows how they answered, and accepts or declines invites from other accounts. A post can also carry Instagram's "Paid partnership" label. Meta offers this only when Instagram is connected through the Facebook Page (not with Instagram Login), using permissions SyncNine already asks for: `instagram_basic`, `instagram_content_publish` and `pages_read_engagement`. The label also needs branded content turned on for the Instagram account. Meta allows 300 reads of the invites and 50 answers a day.

## What to collect before setup

For the first tests one Meta setup owned by the Studio is enough. Each client later repeats this in its own business.

1. **Meta Business portfolio** (business.facebook.com), with the Studio added as admin. Business verification raises WhatsApp limits and allows a display name; first tests don't need it.
2. **Meta app**, type Business, in that portfolio. Add the products WhatsApp, Messenger, Instagram, Facebook Login for Business and Webhooks. Note the **App ID** and **App Secret** (App settings, Basic). To receive messages from the public the app must be **Live**, which needs a privacy policy URL; in Development mode only people with a role on the app reach it.
3. **WhatsApp** (WhatsApp, API Setup in the app):
   - **Phone Number ID** and **WhatsApp Business Account ID**.
   - A **permanent token** from a system user (Business settings, System users) with `whatsapp_business_messaging` and `whatsapp_business_management`, with the WhatsApp account and the app assigned to that system user.
   - A **payment method** on the WhatsApp account. Meta bills template and campaign messages.
   - For a first test, Meta's test number and the temporary token on the API Setup page work, sending to up to 5 numbers you add there. A real number must not be in use on the WhatsApp or WhatsApp Business app.
4. **Facebook Page** you have full control of. SyncNine asks for these at Connect: `pages_show_list`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_manage_posts` (also covers Page videos), `business_management`, plus `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `instagram_content_publish` for an Instagram account linked to the Page. Optional: Meta's Human Agent permission, for replies between 24 hours and 7 days after the customer's last message.
5. **Instagram professional account** (Business or Creator), either:
   - linked to the Facebook Page (connects together with the Page), or
   - through Instagram Login (no Page needed): the **Instagram App ID** and **Instagram App Secret** from the app's Instagram product, with `instagram_business_basic`, `instagram_business_manage_messages`, `instagram_business_manage_comments` and `instagram_business_content_publish`.
   - In the Instagram app, allow access to messages for connected tools (in the account's message settings).
6. **Supabase project:** the Project URL, the publishable key and the secret key (or invite the Studio to the project).
7. **Cloudflare:** Workers on the account that hosts `agentninestudio.com`, and the subdomain for this copy. Campaign sends make about 9 requests per recipient; with the default batch of 40 that needs **Workers Paid**. On the free plan set `CAMPAIGN_BATCH_SIZE` to 4.
8. **Made here, nothing to collect:** `SYNCNINE_ENCRYPTION_KEY`, `CRON_SECRET` (commands in `.env.example`) and the webhook verify token (the setup pages make one).

## Setup

1. Create the Supabase project and apply the migrations:

   ```bash
   npx supabase db push --remote="$SUPABASE_DB_URL"
   ```

   Or paste `supabase/migrations/*.sql` into the SQL editor, in order.
2. In Supabase, Authentication (the local equivalents are in `supabase/config.jsonc`):
   - Keep the Email provider on; staff sign in with email and password.
   - Turn off "Allow new users to sign up". An account someone makes for themselves reads nothing anyway: every policy needs a row in `staff`.
   - Set the minimum password length to 10.
3. Copy `.env.example` to `.env.local` and fill it in.
4. Create the first owner: `npm run add-staff`. More staff are added on the Team page.
5. Sign in, then connect, in this order:
   - **WhatsApp, API Setup:** App ID and App Secret, then the Phone Number ID, WhatsApp Business Account ID and token. Copy the callback URL and verify token into the Meta app (WhatsApp, Configuration) and subscribe to `messages` and `message_template_status_update`. Press "Subscribe app", then "Run checks".
   - **Facebook, Connect & Settings:** add the redirect address the page shows (`<SITE_URL>/api/oauth/facebook/callback`) under Facebook Login for Business, Valid OAuth Redirect URIs. Press Connect, choose the Page. Set the Page webhook to the same callback URL and verify token, with `messages`, `messaging_postbacks`, `message_echoes` and `feed`.
   - **Instagram, Connect & Settings:** connected with the Page already, or use Instagram Login with `<SITE_URL>/api/oauth/instagram/callback` as the redirect, and the Instagram webhook with `messages`, `messaging_postbacks` and `comments`.

## Deploy on Cloudflare Workers

Built with OpenNext (`@opennextjs/cloudflare`). `worker.ts` adds a cron handler that calls `/api/cron/tick` every minute with `CRON_SECRET`: due campaign messages, due posts, Instagram videos still processing, and an hourly tidy-up with Instagram token renewal.

- On a copy that is already live, apply new migrations **before** deploying the new code. The new code reads columns the migrations add.
- `wrangler.jsonc`: the Worker name, the custom domain, `SITE_URL` and `CAMPAIGN_BATCH_SIZE`. Copy it per client.
- `.env.production`: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, which the build writes into the browser code.
- Secrets on the Worker (`npx wrangler secret put NAME`): `SUPABASE_SECRET_KEY`, `SYNCNINE_ENCRYPTION_KEY`, `CRON_SECRET`.
- Build and deploy: `npm run deploy`. It builds, puts the new version live, and checks the sign-in page, the database and the scheduler. If any of them fails for about 4 minutes, it puts the version before back. It never undoes a migration, so migrations only add things the older code can ignore. By hand: `npm run cf:build`, then `npm run cf:deploy`, and `npx wrangler rollback` to go back.
- Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the uploaded code.
- Losing `SYNCNINE_ENCRYPTION_KEY` means connecting WhatsApp, Facebook and Instagram again.

### Copies sold as a subscription

Each client's copy is billed from the SyncNine Console (its own app, `syncnine-console`). On the client's page in the console, make a licence key, then on their copy:

- `wrangler.jsonc` vars: `"CONSOLE_URL": "https://console.automation.agentninestudio.com"`.
- Secret: `npx wrangler secret put LICENSE_KEY` (paste the key when asked), then deploy.

Every hour the copy asks the console for its status and saves it in the `subscription` table, which only the server can read or change. When payment is due or overdue, owners and admins see a banner with a Pay now link. Once the client is past the grace days, not paid yet, paused or cancelled, sending, campaigns, automation rules, the away message and posting stop, and everyone sees a paused page. Messages coming in are still saved, and campaigns and scheduled posts wait as they are, so everything carries on once it's paid. If the console can't be reached, the last known status stays, so a failed check never pauses anyone. Without `CONSOLE_URL` and `LICENSE_KEY` (the Studio's own copy) none of this runs.

## Backups

- **Database:** on Supabase's paid plans it is backed up every day (kept 7 days on Pro). The free plan has no backups, and pauses a project nobody uses. A copy with real customers belongs on a paid plan.
- **By hand, on any plan:** put `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env.backup`, then `npm run backup`. It saves every row and stored file to a folder named after the project and time in `SyncNine backups` in your user folder, or in another folder you name: `npm run backup -- "D:/Backups"`. It holds customers' details, so it refuses a folder inside the code.
- **Restoring:** make a new Supabase project, run the migrations, then run the backup's `restore.sql` in the SQL Editor, or with `psql` when it's large. It puts back everything or nothing, and refuses a project that already has data. Then copy the `files` folder into the `media` bucket, use the same `SYNCNINE_ENCRYPTION_KEY`, and add the staff again.
- Staff sign-ins and who handled what aren't in it, because passwords can't be copied. Rows added while a backup runs may be missed, so run it at a quiet time.

## Watching a live copy

- `/api/health` answers `{"ok":true}`, or 503 with `database` or `scheduler` when that part has stopped.
- GitHub asks the Studio's live sites every half hour (`.github/workflows/live-check.yml`) and emails the owner when one is down or slow three times in a row.
- **Logs:** in Cloudflare, open the Worker, then Observability. Errors are kept for up to 7 days, each with an `app` and a `problem` to filter by. Visits aren't logged, and the app keeps names, numbers and message text out of what it writes. 1 in 20 visits is traced, to see where the time goes; traces may count towards the bill on Workers Paid.
- **Speed:** the Worker's Metrics page shows the usual (P50) and slowest (P90, P99) times.

## When something fails

- **Meta is down or refuses:** a campaign goes on hold and tries again after 1, 5, 15, 30, then every 60 minutes. After a day it pauses and waits for "Try again". People who already got the message never get it twice, and "Send again" goes only to those it failed for.
- **The database is slow:** a query is given up after 10 seconds (files after 60). The page then says it didn't load and offers "Try again"; it never shows an empty list as if there were nothing.
- **The internet drops while saving:** the form keeps what was typed and says no answer came back.

## Testing

- `npm test`: unit tests (webhook parsing, signatures, reply windows, rules, which messages make a lead, lead links, collab invites, opening hours, CSV, templates, flows, message bodies, encryption) and database tests. The database tests apply the migrations to PGlite (Postgres in WebAssembly, so no Docker) and check the server helpers and every role's access: signed out, signed in without a staff row, agent, admin and owner.
- `npm run check:queries`: checks every Supabase query in `src/` (tables, columns, embedded tables, written keys, conflict targets) against the database the migrations make. Typecheck can't, because the Supabase client is untyped.
- `npm run test:e2e`: signed-out checks against the dev server at 1440 and 390 wide: the sign-in page (accessibility, tap sizes, no sideways scrolling at 320, failing closed when the database is down) and that pages, files, exports, the webhook, the scheduler and server actions refuse requests without a session, signature or secret. No Supabase project needed.
- `npm run lint`, `npm run typecheck`, `npm run build`.

Signed-in pages and Meta calls need a real Supabase project and Meta app. On a staging copy:

1. Message the WhatsApp number from a phone; it shows in Live Chat; reply.
2. Create a template, sync it once approved, send it from Direct Message, then run a campaign to 2 numbers.
3. Add a rule on each channel; comment on a Page post and an Instagram post, and DM both accounts.
4. Schedule a cross-post 15 minutes ahead and watch it publish; cancel and retry one from the calendar.
5. Run the checks on WhatsApp, API Setup.
6. Make a lead link, scan its QR code with a phone and send the message; it shows under Leads. Complete a booking form and send a keyword a rule saves as a lead.
7. Post a photo that invites a second Instagram account, accept it there, and check the answer on Brand Collabs. Invite this account from the second one and accept it in SyncNine.

## Known limits

- Long lists show the newest first, with a button for more: up to 1,000 chats, 900 messages in a chat, 1,000 leads and 1,000 log lines. Search finds older chats and leads, and the downloads hold them all.
- Templates: header text variables and web address variables aren't filled by SyncNine, so templates made elsewhere with them aren't offered for sending. Authentication templates can be created but not sent.
- Campaign lists: CSV or pasted numbers (no Excel files), up to 10,000 people.
- WhatsApp Flows: one-screen forms. Flows that call your own server (dynamic flows) are not built.
- Instagram carousels with videos may fail if Meta hasn't finished processing a video when the carousel is made; post them again with Retry.
- A post stuck in "Publishing" needs Retry from the calendar.
- A private reply to a comment may open a separate Messenger or Instagram thread from the person's existing one.
- Someone who comments and later writes privately may show as two leads, because Meta can give the two different ids.
- Leads from Facebook and Instagram lead ads (Meta's own forms) and from a website form are not built.
- Collab invites aren't offered with Instagram Login. Meta decides how an invited account is told; if they see nothing, they can find the invite in Instagram's collaboration requests.
- Cross-posting goes to Instagram and Facebook only (no LinkedIn, X, Threads or Telegram).

## Scripts

- `npm run dev`, `npm run build`, `npm run cf:build`, `npm run cf:deploy`
- `npm run typecheck`, `npm test`, `npm run check:queries`, `npm run test:e2e`, `npm run lint`
- `npm run add-staff`: add a staff account from the command line.
- `npm run deploy`, `npm run backup`: see above.

On Windows PCs where Smart App Control blocks unsigned programs, `npm run lint` can't start Biome's binary; run the same Biome version's WebAssembly build instead. `vite` is pinned (package.json, `overrides`) to a version whose native module Smart App Control allows, so `npm test` runs there.
