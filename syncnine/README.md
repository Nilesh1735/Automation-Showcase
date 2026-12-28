# SyncNine

WhatsApp, Instagram and Facebook in one place for a business's team. One copy of this app serves every client. Each client (a workspace) has a database, files and Meta connections of its own, and nothing is shared between them. It runs on Cloudflare alone: Workers for the app, and for each workspace two SQLite Durable Objects, one for its database and one for its photos and files.

- **Leads:** everyone who asked about something, on one board from New to Won or Lost, with follow-up dates, notes, lead links with QR codes, and a CSV download.
- **WhatsApp:** Live Chat, Direct Message, Bulk Campaigns, Automation Rules, Templates, WhatsApp Flows, API Setup (opt-outs, away message, logs, connection checks).
- **Instagram:** Direct Messages, Comments, Content, Brand Collabs, Automation Rules, Connect & Settings.
- **Facebook:** Messages, Comments, Automation Rules, Connect & Settings.
- **Cross-post:** one post to Instagram and Facebook, now or scheduled, and the Content Calendar.
- **Team:** owner, admin and agent roles. Agents work leads, chats and comments; lead settings, setup, templates, campaigns, rules and posting are for admins.

Meta tokens and app secrets are entered in the app, sealed with AES-256-GCM (`SYNCNINE_ENCRYPTION_KEY`) and kept in the workspace's `connection_secrets`, which no signed-in person can read. They are never shown again.

## Leads

A lead is added when:

- a customer completes a WhatsApp form of the kind Lead form or Booking;
- a message or comment matches an automation rule with "Save as a lead" on (WhatsApp, Instagram or Facebook);
- a customer sends the ready message from a lead link or its QR code (Lead settings makes them; the code at the end, like `Ref K7P2M`, says which link it was);
- a customer writes after tapping an ad that opens WhatsApp (the ad's ID, link and headline are kept);
- someone on the team ticks Lead in a chat, or adds a person by hand.

One person has at most one open lead: asking again updates it, and a new one starts only after the last was won or lost. New leads get a follow-up date and, if set, a person: always the same one, or the team in turn. Someone who already handles the chat keeps the lead. All of this happens in one database function, `capture_lead`.

Everyone on the team works leads. Only owners and admins delete them, download them or change Lead settings.

## Brand collabs

Instagram, Brand Collabs invites up to 3 accounts to co-author a photo, reel or carousel, shows how they answered, and accepts or declines invites from other accounts. A post can also carry Instagram's "Paid partnership" label. Meta offers this only when Instagram is connected through the Facebook Page (not with Instagram Login), using permissions SyncNine already asks for: `instagram_basic`, `instagram_content_publish` and `pages_read_engagement`. The label also needs branded content turned on for the Instagram account. Meta allows 300 reads of the invites and 50 answers a day.

## What a client needs from Meta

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

The webhook verify token is made on the setup pages. Nothing else needs collecting.

## A new client

1. Add them in the SyncNine Console (`syncnine-console`) and press "Make their SyncNine". That makes their workspace and a link, for their owner to choose a password. It works once, for two days.
2. They sign in and connect, in this order:
   - **WhatsApp, API Setup:** App ID and App Secret, then the Phone Number ID, WhatsApp Business Account ID and token. Copy the callback URL and verify token into the Meta app (WhatsApp, Configuration) and subscribe to `messages` and `message_template_status_update`. Press "Subscribe app", then "Run checks".
   - **Facebook, Connect & Settings:** add the redirect address the page shows (`<SITE_URL>/api/oauth/facebook/callback`) under Facebook Login for Business, Valid OAuth Redirect URIs. Press Connect, choose the Page. Set the Page webhook to the callback URL and verify token the page shows, with `messages`, `messaging_postbacks`, `message_echoes` and `feed`.
   - **Instagram, Connect & Settings:** connected with the Page already, or use Instagram Login with `<SITE_URL>/api/oauth/instagram/callback` as the redirect, and the Instagram webhook with `messages`, `messaging_postbacks` and `comments`.
3. They add their team on the Team page.

An email signs in to one workspace only. Every workspace has its own callback URL, so copy it from that client's own page.

## Deploy on Cloudflare Workers

Built with OpenNext (`@opennextjs/cloudflare`). `worker.ts` holds the databases, the live links of open screens, the stored files, and a cron handler that runs every workspace's scheduler each minute: due campaign messages, due posts, Instagram videos still processing, and an hourly tidy-up with Instagram token renewal.

The first time:

1. **Plan:** it runs on Workers Free, within its limits: 50 calls to Meta and 10 ms of processor time per run, and 5 GB for all databases and files together. When that is full, nothing more is saved, chats included. Use Workers Paid once clients pay, and set `SUBREQUEST_LIMIT` in `wrangler.jsonc` to `10000`.
2. **Keys:** `npm run set-keys` in `syncnine-console`. It makes what's missing on both Workers and shows none of them.
3. **Deploy:** `npm run deploy`, here and in `syncnine-console`.

After that, `npm run deploy` is all an update needs. It builds, puts the new version live, and checks the sign-in page, the database and the scheduler. If any of them fails for about 4 minutes, it puts the version before back. By hand: `npm run cf:build`, then `OPEN_NEXT_DEPLOY=true npx wrangler deploy`, and `npx wrangler rollback` to go back.

- **Settings** are in `wrangler.jsonc`: the Worker name, the custom domain, `SITE_URL`, `CONSOLE_URL`, `CAMPAIGN_BATCH_SIZE` and `SUBREQUEST_LIMIT`.
- **Table changes** go at the end of `migrations` in `src/lib/db/schema.ts`; never change one that has been live. Each database applies what it's missing when it's next opened, whole or not at all. Going back to an older version doesn't undo them, so only add things the older code can ignore.
- Cloudflare can't go back to a version from before a Durable Object class was added, so the first deploy with these databases can't be undone by `npm run deploy`.
- Don't deploy from a folder that has `.env.local`: OpenNext copies every `.env` value into the uploaded code.
- Losing `SYNCNINE_ENCRYPTION_KEY` means every client connects WhatsApp, Facebook and Instagram again.

### Subscriptions

Every hour each workspace asks the Console for its status, with the licence the Console gave it, and saves it in the `subscription` table, which only the server can read or change. After a payment, a pause or a cancellation the Console has it ask at once. When payment is due or overdue, owners and admins see a banner with a Pay now link. Once the client is past the grace days, not paid yet, paused or cancelled, sending, campaigns, automation rules, the away message and posting stop, and everyone sees a paused page. Messages coming in are still saved, and campaigns and scheduled posts wait as they are, so everything carries on once it's paid. If the Console can't be reached, the last known status stays, so a failed check never pauses anyone.

## Backups

- **By itself:** Cloudflare keeps 30 days of every database's history. `npm run backup -- --go-back <workspace> "2026-12-27T10:00:00+05:30"` takes one client back to that moment and prints the command that undoes it. Files aren't part of this.
- **By hand:** `npm run backup` saves every workspace's rows and stored files to a folder named after the site and time in `SyncNine backups` in your user folder, or in another folder you name: `npm run backup -- "D:/Backups"`. It needs `SITE_URL` and `STUDIO_KEY` in `.env.studio`, which `npm run set-keys` writes. A backup holds customers' details, so it refuses a folder inside the code.
- **Putting one back:** `npm run backup -- --put-back "<backup folder>"`. It only fills databases that are gone, never one that's there. Use the same `SYNCNINE_ENCRYPTION_KEY`. Passwords, saved only as scrambled codes, come back too.
- Rows added while a backup runs may be missed, so run it at a quiet time.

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

- `npm run dev`: the app on this computer, with settings from `.env.local` and its databases in `.data`.
- `npm run preview` in `syncnine-console`: this app and the Console together, as they run on Cloudflare, with empty databases and keys of their own.
- `npm test`: unit tests and database tests. The database tests run the real tables and functions in Node's own SQLite and check every role's access: signed out, agent, admin and owner.
- `npm run check:queries`: checks every query in `src/` (tables, columns, embedded tables, written keys, conflict targets) against the tables. Typecheck can't, because the database client is untyped.
- `npm run cf:build`, then `npm run test:e2e`: the built app in Cloudflare's runtime on this computer, in a real browser, with a stand-in for Meta (`e2e/meta.mjs`), so nothing leaves the computer. It goes through a new client's first day, chats, leads, campaigns, rules, templates, forms, posts, collabs, comments, the team, and every page's accessibility and width.
- `npm run lint`, `npm run typecheck`, `npm run build`.

The stand-in can't show how Meta itself behaves. With a real Meta app, in a workspace of the Studio's own:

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

- `npm run dev`, `npm run build`, `npm run cf:build`, `npm run deploy`, `npm run backup`
- `npm run typecheck`, `npm test`, `npm run check:queries`, `npm run test:e2e`, `npm run lint`

On Windows PCs where Smart App Control blocks unsigned programs, `npm run lint` can't start Biome's binary; run the same Biome version's WebAssembly build instead. `vite` is pinned (package.json, `overrides`) to a version whose native module Smart App Control allows, so `npm test` runs there.
