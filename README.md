# Alitaptap

A free pet memorial website for the Philippines (working name). Visitors walk freely through 3D island parks at dusk and see every pet's photo glowing in a capiz lantern. English by default, with a Filipino option.

It is a website for laptops, desktops and phones, not a mobile app.

## What's in this folder

| File | What it is |
| --- | --- |
| `docs/Alitaptap plan.docx` | Research and implementation plan, snapshot of 10 Dec 2026, with the architecture and timeline diagrams |
| `docs/Alitaptap plan.md` | The same plan as Markdown, handy as context for AI coding tools (diagrams left out) |
| `docs/Plan online.url` | Opens the live plan in Claude, which always has the latest version |
| `design/Design canvas.url` | Opens the visual concept: desktop and phone screens for the home page, park walk and memorial page |

## Key facts from the plan

- **Approach:** start on free tiers and pay for a service only when traffic or revenue calls for it
- **Stack:** a static React site and small Workers on Cloudflare, Three.js via React Three Fiber, Supabase Free (Singapore), Cloudflare R2, Resend, PayMongo, OpenAI moderation
- **Costs:** about ₱5,400 one-time, plus city or municipal permits once you sell; about ₱56 a month on free tiers; about ₱3,300 a month once every service is on a paid plan
- **Timeline:** start 4 Jan 2027; public launch 7 Jun 2027 with a hired team, or about mid-August if you build it yourself; Undas campaign 1-2 Nov 2027
- **Colours:** Dagat teal #143D4C, Alitaptap gold #F4C95D, Capiz pearl #F3EDE2, Abaca cream #FBF8F2, Kape brown #3A2E28
- **Fonts:** Fraunces for headings, Plus Jakarta Sans for the interface

## Development

The first build slice follows the plan's first step: a walkable 3D island park with one grove of 50 sample lanterns (Cebu), the memorial page, the home page, and the database with its access rules. The second adds the core of the first release: making a memorial (photo, details, story, sign-in with an emailed code), the share picture, and "Your memorials". The third adds the owner's tools (change a memorial and its photo, delete it, hide messages, download everything) and the review queue for moderators, behind two-factor sign-in. The fourth adds inviting family to a memorial, and the fifth date reminders by email (from the plan's phase 2). Staff work in a separate admin app (`admin/`): numbers, the review queue, memorials, accounts, parks and an activity log. Local development runs on the live Supabase project: there is no sample-data mode.

Needs Node 22.22 or later.

```sh
npm install
npm run dev       # site and Worker at http://localhost:5173, on the live database
npm run dev:admin # the admin app at http://localhost:5175, on the live database
npm test        # database rules (in PGlite), dates, screening, the make form, park layout, API, pages
npm run check   # build, typecheck and tests
```

**Local dev uses live data.** `npm run dev` and `npm run dev:admin` read and write the real Supabase project and the real photo bucket (`alitaptap-photos`, as a remote binding, so you need to be signed in to Cloudflare with `npx cf auth login`). Memorials, messages and lights made locally are real and public, and admin changes such as switching the park layout change the live site. Test with family-only memorials and delete them afterwards. Sign-in codes arrive by email, and admin sign-in uses your real staff account and authenticator app. Both apps need their keys: `.dev.vars` (see `.dev.vars.example`) and `admin/.dev.vars` (see `admin/.dev.vars.example`). Each has its own debugger port (9230 for the site, 9231 for the admin), so both run at once.

| Folder or file | What it is |
| --- | --- |
| `src/` | The React site: pages, the 3D park (`src/park/`), English and Filipino strings (`src/locales/`) |
| `worker/` | The Cloudflare Worker: `/api/*`, sign-in, photo uploads, share tags on memorial pages, visitor sessions, screening |
| `shared/` | Code both halves use: places, date rules, screening rules, the seed pets |
| `supabase/` | Database tables, access rules and API functions (migrations), and the seed data |
| `tests/` | Vitest tests; the database tests run in PGlite, an in-process Postgres |
| `admin/` | The admin app: its own Worker (`admin/worker/`), pages (`admin/src/`) and settings (`admin/cloudflare.config.ts`) |
| `scripts/` | `npm run db:generate` (places and seed SQL), `npm run i18n:missing`, `npm run admin:secret` (a staff member's authenticator secret), `npm run supabase` (the Supabase CLI with this project's own token), `node scripts/og-image.ts` (share picture) |
| `cloudflare.config.ts` | The Worker's settings and bindings: data mode, rate limiters, photo bucket, secrets |

GitHub runs `npm run check` on every push to main and every pull request (`.github/workflows/check.yml`). It needs no secrets and deploys nothing.

The automated tests never touch Supabase: the Worker tests run on an in-memory copy of the data (`tests/worker/support/`), switched on by `TEST_MODE`, which only the tests set. The live site is the Worker `app` at https://app.alitaptap.workers.dev: deploy with `npx cf deploy --secrets-file .dev.vars.production` (git-ignored; it holds the production secrets, and `.env.production` the public Turnstile site key). Migrations go to the project with the Supabase CLI: `npm run supabase -- db push --remote=<project ref>`. It uses this project's own access token (`SUPABASE_ACCESS_TOKEN` in the git-ignored `.env.supabase`, made at https://supabase.com/dashboard/account/tokens for this project only, with **Database**: read and write), because `supabase login` keeps one account for the whole computer. Sign-in emails need the project's own email sender (SMTP), because Supabase's free plan won't change the email template otherwise; the template, which carries the 6-digit code, is `supabase/templates/sign-in-code.html`, and the code length must be 6.

### Making a memorial

- **Sign-in.** Email and password. Registering takes a 6-digit emailed code once, to confirm the address; after that the password alone signs in, for 30 days at a time. A forgotten password is replaced with a new code, and so is a missing one, for accounts made when sign-in was by code only. The password (at least 8 characters) is a Supabase Auth password, stored hashed by Supabase and saved only after the code is right. The Worker checks both with Supabase, then sets its own signed cookie (`alt_u`, sent only to `/api`), so the browser never holds a Supabase token. Code requests are limited to 5 a minute per email and per visitor, and password attempts to 5 a minute per email (`AUTH_LIMITER`).
- **Photos.** The browser crops the photo and makes three JPEG copies: 400×400 for lanterns and lists, a square up to 1200 px for the page, and the 1200×630 share picture. Redrawing drops the location and everything else phones store in photos. The Worker checks each copy's size and format, strips any metadata blocks again, and stores the copies in the R2 bucket `alitaptap-photos` (binding `PHOTOS`), served from `/api/photos/`. Locally the bucket lives in `.cloudflare/state/`. Before deploying, create it with `cf r2 buckets create alitaptap-photos`.
- **Screening.** A name or story that the word list or OpenAI flags holds the whole memorial: only its owner sees it, marked "Waiting for a quick check". A flagged photo, or one that could not be checked, holds only the photo. A photo marked sensitive stays blurred, gets no share picture and never hangs on a lantern. Moderators decide on held memorials, photos and messages in the admin app's review queue (below).
- **Limits.** 10 memorials per account per day.

Before sign-in works with a Supabase project:

1. **Email templates** (in the Authentication settings): put `{{ .Token }}` in both the "Confirm signup" and the "Magic Link" templates, so the email carries the 6-digit code. Someone signing in for the first time gets "Confirm signup"; everyone after that gets "Magic Link".
2. **The Email provider's settings:** set the email OTP expiry to 600 seconds, since the site says the code works for 10 minutes, and keep the code length at 6.
3. **Custom SMTP:** Supabase's built-in sender is for trying things out and allows about 2 emails an hour. Set up your own SMTP service before launch, then raise the email limit in the Auth rate limits.
4. **Rate limits:** the Worker calls Supabase Auth on everyone's behalf, so Supabase's per-IP limits count Cloudflare's addresses, not each visitor's. Watch for 429s on sign-in and raise the limits if needed: the Worker applies its own per-email and per-visitor limits.

### The owner's tools

- **Change.** `/edit/<slug>`, from the memorial page or "Your memorials": the same fields and checks as making one, and the photo kept, swapped, removed or marked sensitive. Changed words are screened again: words that need a look take a published memorial back to "Waiting for a quick check", and a held memorial goes up once its words pass. When the name or years change, the browser draws a new share picture from the saved photo. Old photo files are deleted from R2 at once.
- **Delete.** On the same page, after a confirmation: the memorial, its lantern, photo files, messages and offerings go for good. Reports a moderator already decided stay in `reports` for the record, without the memorial; open ones go.
- **Hide messages.** The owner sees Hide instead of Report on each message. A hidden message disappears at once, and any reports on it are settled.
- **Delete the account.** "Delete my account" on "Your memorials", after the password again (`POST /api/me/delete`): every memorial they made with its photo files, their family links, reminders and the Supabase Auth sign-in, for good. Lights and messages left on other pages stay, because they were never linked to an account. Needs migration `20261225000100_account_privacy.sql`.
- **Download.** "Download my data" on "Your memorials" (`/api/me/export`): one JSON file with every memorial, its photos' addresses and its messages.

### Family

The owner invites family from the Family button on their memorial (`/family/<slug>`).

- **Inviting.** The owner types a relative's email and gets a link (`/invite/<token>`) to send them, by Messenger or any chat: the site sends no email. The link works for 14 days, only for someone who signs in with that email (the code sent when they registered proves the address is theirs). The database keeps only a hash of the link's token, so the link is shown once; "New link" makes another and the old one stops working. Up to 20 people per memorial.
- **What family can do.** Open the memorial even when it is family-only, held for review or taken down; hide messages on it; see it in "Your memorials" with a Family badge. Only the owner changes, deletes, or invites.
- **Leaving.** The owner removes anyone or cancels an invitation; a member can leave from the memorial page. Deleting a memorial removes its family list.
- **Trying it.** Make a family-only memorial, invite an address, copy the link, sign out, open the link and create an account with that address (the code arrives by email).

### Date reminders

The owner or a family member ticks "Email me on these dates" under a memorial's marked dates (9th night, 40th day, first year, birthday, adoption day, Undas).

- **Consent.** Off until someone turns it on, for themselves only. The sentence beside the box is stored word for word with the time (`reminders.consent_text`, `consented_at`); it lives in `shared/reminders.ts`. "Download my data" lists each reminder and its consent.
- **Sending.** A cron trigger runs every hour (`triggers` in `cloudflare.config.ts`). Between 7 am and 9 pm Manila time it sends each reminder due that day through Resend's batch API (100 per call, with an idempotency key), then marks it sent, so a failed hour is tried again the next. One email a day per reminder; Undas is one email, on 1 November. The address comes from the account at send time.
- **The email.** What day it is, a ready-made message to paste into Messenger, a link to the memorial, and a stop link that works without signing in (`/reminders/off/<id>?s=<signature>`), plus one-click unsubscribe headers for mail apps. English only for now. "See an example email" under the box shows the next one.
- **Leaving.** Someone who leaves a family, or is removed, stops getting its reminders; deleting a memorial deletes them.
- **Setup.** Set `RESEND_API_KEY` (a secret), `EMAIL_FROM` on a domain verified with Resend, and `SITE_URL` (the address for links). Without them no reminder is sent and the Worker logs why.
- **Trying it.** Reminders are sent by the hourly cron trigger on the deployed Worker; `npm run dev` does not run it. The Worker tests send a day's reminders into an in-memory outbox (`tests/worker/reminders.test.ts`).

### The admin app

Staff use a separate app, not a page of the public site: its own Worker, `admin` at https://admin.alitaptap.workers.dev, built from `admin/`. It shares the database, the photo bucket and the code in `shared/` and `worker/`, but has its own secrets and sessions, so a problem on one side does not open the other. The public site has no staff routes at all.

- **Roles.** Superadmins see and manage everything. Moderators only work the review queue. The lists are Worker secrets, `SUPERADMINS` and `MODERATORS`, as `email:SECRET` pairs; `npm run admin:secret -- you@example.com` makes a secret and the setup key for an authenticator app. The role is looked up again on every request, so taking a line out ends that person's access at once. The Worker checks the role on every route (`shared/admin.ts` lists who may open what), and the database functions check it again.
- **Sign-in.** Email and password first, then the code from the authenticator app. The first step only says whether to go on, with the same answer for a wrong password and for someone who is not staff; the session starts only when the second step finds all three right. Passwords are Supabase Auth passwords on the staff member's own account (stored hashed by Supabase; at least 12 characters). The first time, or after forgetting it, a staff member sets their own password from the sign-in page with an email code plus the authenticator code; nobody can set or see another person's. The app never shows an authenticator secret: the public site resets the same password with an email code alone, so the authenticator is what keeps someone with only the inbox out. For a new phone, make a new secret with `npm run admin:secret`. Email codes go only to listed staff, but every address gets the same answer. An authenticator code works once. Sign-ins are rate-limited by address and by network. The session cookie (`alt_staff`) is HttpOnly, same-site only and lasts 12 hours. Changes need a same-origin JSON request. Pages send no-index, no-framing and a strict content policy (`admin/public/_headers`). For a second lock, put the hostname behind Cloudflare Access.
- **Overview.** Totals now, and new memorials, accounts, lights, messages and shares for each Manila day over the last 7, 30 or 90 days. Each chart can be read with the keyboard and shown as a table.
- **Review queue.** What screening held and what visitors reported, oldest first, against the 24-hour aim. A memorial: Publish or Keep, or Take down; its owner still sees it, marked "Hidden by a moderator", and can change, download or delete it. A photo: Keep, Keep blurred, or Remove, which deletes its files. A message: Show or Keep, or Remove. Each decision settles the item's open reports. The menu shows how many items wait, asked again every two minutes and after each decision.
- **Memorials.** Search by name or link name, filter by state, visibility and place, and page through, newest first. One memorial shows its details, counts, messages, reports and staff history. Superadmins can take it down or publish it again, change who can see it, blur or remove its photo, remove a message nobody reported (or show a held one), or delete it with its photo files. Deleting asks for the name typed out.
- **Accounts.** Email addresses show masked (`a•••@gmail.com`); a full address shows only after a reason is given, and that is recorded. Search with a whole address to find one account. **Block** stops an account making, changing or sharing memorials (the API answers `blocked`). It can still sign in, download and delete. **Delete** removes everything the account made, then the sign-in itself through Supabase Auth. Staff cannot block or delete their own account.
- **Review emails.** An hourly cron on the admin Worker (`admin/worker/review-alert.ts`) emails everyone on the staff lists when something new needs review, from 7 am to 9 pm Manila time; the 7 am run also writes when anything has waited more than 24 hours. The email has counts only. It is off until a domain is verified with Resend: then set `EMAIL_FROM` in `admin/cloudflare.config.ts` and add `RESEND_API_KEY` to the admin Worker's secrets.
- **Activity log.** Every staff action, with who, when and the reason given, written in the same transaction as the change (`admin_audit`). The log cannot be edited, deleted or emptied, even with the service key.
- **Running it.** `npm run dev:admin` uses the live project, with the keys and the staff lists in `admin/.dev.vars` (see `admin/.dev.vars.example`). To deploy: `npm run build`, then `cd admin && npx cf deploy --prebuilt --secrets-file .dev.vars.production` (the admin folder has no package.json of its own, so the deploy uses the build output), after the database migrations are pushed.
- **Caching.** Photo files keep their address for life, so browsers cache them for a day: a browser that already showed a deleted photo may keep showing it until then. Memorial data is cached at the edge for up to 15 seconds, and park pages for a minute.

### Park layouts and closed parks

On the admin app's **Parks** page (a change from the plan, which has one park per province).

- **Layout.** "One park per province" (82 provinces, Metro Manila by city, plus All islands and Abroad) or "Island parks" (Luzon, Visayas, Mindanao, and All islands & abroad for pets from abroad or with no place). Every public memorial keeps a lantern in both layouts at once (`pets.province_*` and `pets.island_*`; `park/grove/slot` copy the active one), so switching is instant and moves nobody. The pet's province is still saved and shown. In the island layout an old `/park/<province>` link opens its island park. Public pages are cached for up to a minute, so a switch shows within that.
- **Closing a park.** A closed park keeps its lanterns and shows a notice. New memorials from there are still made and public, but wait without a lantern in that layout; when the park opens again they are hung, oldest first.
- **Big parks.** Parks with more than 8 groves get previous / next buttons and a menu instead of one button per grove.

Not built yet: sign-in with a mobile number, Facebook or Google, SMS reminders, the partner and refund tools for admins, and the phase 2 and 3 features.
