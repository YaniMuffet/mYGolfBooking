# mYGolfBooking — Version 15.0 (Cloudflare Pages + D1)

A standalone golf booking PWA, separate from YGolfScoreCard. No player password is required. All visitors can see events, tee groups and player names. New email addresses must be verified once; subsequently, a player can sign in using the registered email and any name (editable descriptor). This is a convenience identity for a trusted group, not secure repeat authentication: anyone knowing a verified email can impersonate its owner. Admin remains password-protected.

## Upgrade to Version 15 (read first)

1. Pause booking activity, save a private Admin JSON backup and record a D1 Time Travel bookmark. Disable any previously deployed reminder Worker until it is upgraded.
2. If v14 has not been applied, execute `migration_v14.sql` once (adds users.email_notifications with default 0). Then apply `migration_v15.sql` once; execute each complete SQL statement separately in the existing D1 Console. Verify PRAGMA table_info(bookings) includes pending_until, PRAGMA table_info(outbox) includes verification_id, and SELECT * FROM app_settings shows verification_minutes=180. Do not rerun migration_v11.sql if already applied. Existing booking rows remain confirmed; no old bookings are automatically deleted.
3. From v14 replace functions/api/[[path]].js, lib/core.js, public/app.js, public/sw.js and package.json. If still on v12, also replace public/index.html and public/style.css. Keep all migrations and schema.sql for future installation records.
4. Configure a working email provider before enabling new registrations. You may retain Resend with a verified sending domain, or use the Gmail API as described below (no purchased domain). Global EMAIL_NOTIFICATIONS and individual opt-in govern only optional messages; mandatory verification invitations always send if a provider is configured.
5. Redeploy the Pages app, close/reopen the PWA, and deploy the v15 scheduled Worker (reminders/worker.js plus lib/core.js) against the same DB, with a five-minute cron and the same provider credentials. Even when optional mail is off, the Worker processes verification mail and cleans expired bookings. Without the Worker, API requests still release expired places immediately, but physical deletion and retry are deferred while nobody uses the app.
6. Verify with a disposable test event: unverified guest holds a place, correct the address, verify through the new link, try the old link, check that an expired pending booking disappears, and clean up unverified users in Admin. Test actual mail delivery before using it with golfers.

### First-time verification and pending booking rules

A new or previously unverified email gets a verification link. Continue after clicking and confirming the email link (on any device), or cancel the request and correct the address. A registered verified email signs in immediately; the supplied name updates the player profile, not historical displayed booking names. Old unverified sessions are no longer accepted. Previous verified users, sessions and bookings remain intact. The remembered sign-in form and per-player optional notification preference remain. First-time verification requires a working email service even if optional notifications are switched off. A previously verified address can still be impersonated, so keep this app within a trusted group.

Booking for a verified email is confirmed immediately. Booking for an unverified email is provisional, reserves its tee capacity and counts toward the one-booking-per-day rule. A mandatory verification invitation is queued; default deadline is three hours from reservation. When the golfer confirms a valid link, all their still-unexpired pending bookings become confirmed. At expiry, the hold is deleted and the place is released. Existing confirmed bookings are not retrospectively verified or deleted. Pending deadlines are calculated from the invitation, not tee time; Admin should choose a short verification window for late bookings.

The booker or Admin may change the name and email while pending. Changing only the name keeps the original deadline and link. Changing the email to a verified address confirms immediately; to an unverified address it revokes the old invitation, rechecks daily availability, issues a new link and restarts the deadline. Confirmed booking email cannot be changed; cancel and rebook if necessary. A booker may correct or cancel an unexpired pending identity after public booking closes, but may not change the tee time outside the normal booking window. Admin event rescheduling preserves the pending status and deadline.

Admin → Verification settings sets the time window (0.25–72 hours, default 3). Existing pending deadlines do not change when the setting is edited. Admin → Unverified users lists registered unverified addresses, pending holds, requests and legacy confirmed bookings, with explicit cleanup by email. Cleanup revokes outstanding requests, removes pending bookings and the unverified identity. It retains any legacy confirmed bookings; removing a verified player is blocked. Expired booking deletions appear in the audit log. Verification emails are retried independently of optional notification preference. Only verified, opted-in recipients receive optional notifications.

Backup format v15 preserves pending deadlines, supports restore from v1/v2/v3/v6/v8, and on restore drops expired pending holds, confirms only already-verified emails or creates fresh verification requests for unexpired holds. Do not restore a v15 backup into an older app. No credentials or verification tokens are exported in backups.

### Gmail API setup (optional alternative to Resend)

Use a dedicated Gmail account and a Google Cloud project with Gmail API enabled. Configure an OAuth client and obtain an offline refresh token for the sending account using only the Gmail send scope (https://www.googleapis.com/auth/gmail.send). Use production/published consent settings appropriate for a single owner (testing-mode refresh tokens may expire after seven days). Follow Google's setup instructions; do not share secrets or tokens in chat, commit them to GitHub, or expose them in client code. Configure these production variables in the Pages project and the scheduled Worker:

| Name | Type | Value |
| --- | --- | --- |
| EMAIL_PROVIDER | Text | gmail (unset or resend uses Resend) |
| GMAIL_FROM | Text | Bare email address of the dedicated Gmail sender |
| GMAIL_CLIENT_ID | Secret | OAuth client ID |
| GMAIL_CLIENT_SECRET | Secret | OAuth client secret |
| GMAIL_REFRESH_TOKEN | Secret | Offline refresh token |
| EMAIL_NOTIFICATIONS | Text | false by default; true enables optional opted-in notifications |
| APP_ORIGIN | Text | Actual deployed HTTPS Pages URL |
| ADMIN_PASSWORD | Secret | Existing Admin password (Pages only) |
| DB | Binding | Existing D1 database |

Gmail delivery is implemented and mocked locally; real authorization and delivery must be tested. Gmail account limits still apply. Gmail does not provide the same idempotency key behavior as Resend; retries following an ambiguous network failure can produce duplicate emails, but a link can only be confirmed once. To retain Resend, leave EMAIL_PROVIDER unset or set it to resend and use an actual verified sender domain and RESEND_API_KEY/MAIL_FROM. The existing resend.dev test sender cannot deliver to other players. If no working provider is configured, new-email sign-in and new unverified guest bookings are blocked; previously verified players and prior confirmed bookings remain usable.

37 local tests passed, including first-time verification, name correction, provisional expiry, email correction and link revocation, Admin cleanup, backup/restore, Gmail mock delivery, and migration. Production verification and unattended cron testing are pending.

## Upgrade existing Version 13 deployment to v14 (only if not already upgraded)

1. Pause bookings and export an Admin JSON backup; record a D1 Time Travel bookmark. If the optional reminder Worker is running, disable its cron before upgrading to prevent the old version sending without consent.
2. In the existing D1 Console run `migration_v14.sql` exactly once. Verify `PRAGMA table_info(users);` shows `email_notifications` with default 0. The migration changes only this column; old player names, email identities, sessions, bookings and flags are retained.
3. Replace these six files in GitHub:
   - functions/api/[[path]].js
   - lib/core.js
   - public/app.js
   - public/style.css
   - public/sw.js
   - package.json
   Keep migration_v14.sql and schema.sql for future installation records.
4. Verify deployment and reopen the PWA. If you deployed the optional reminder Worker, redeploy it with the v14 worker.js and lib/core.js before enabling the cron.

Sign in has an Email notifications switch, initially Off. On the same device the last successful name, email and selection prefill the form; changing the profile preference also updates remembered details. Sign out retains these details; Forget this device signs out and clears them. Forget saved details clears the prefill. Browser storage clearing or a new device starts with blank name/email and notifications off. A sign-in saves the selected preference for that player across devices. A new device has no previous local preference.

All existing users and unregistered guests are opted out by default. Only recipients with their own registered opt-in are queued for booking notifications, creator notifications, waiting-list notices or reminders. Selecting off removes unsent notifications for that recipient. First opting in discards older queued notices for the address so stale mail is not sent. Processing also removes obsolete pending verification emails and pending notifications for recipients with no opt-in. Sent emails cannot be recalled. An email already in flight when a player switches off may still arrive.

Delivery additionally requires the global EMAIL_NOTIFICATIONS=true plus a working Resend configuration. When unavailable, the app still saves preference and all booking changes, and explains that email delivery is unavailable. No new email provider is added. The app cannot validate ownership or whether a correctly formatted address exists. Invalid format is rejected; a valid-looking incorrect mailbox may bounce or even receive messages at the wrong address. Immediate provider errors appear in Admin; provider acceptance is not proof of delivery and downstream bounces are not tracked by the current app. Check My bookings for authoritative status.

A registered name must match the email's existing registration (case and extra whitespace ignored). A typo in an already registered name is not automatically corrected. An email typo creates a distinct identity; bookings tied to the old one are not transferred automatically. Admin assistance is needed; an account correction/merge screen is not included. Cancelling and rebooking with corrected details is available, but it may affect availability. Do not reassign identities based only on a guessed name. Name/email-only sign-in is still unsuitable for public or sensitive use because it does not prove ownership. Limit distribution to trusted players, and clear remembered details on shared devices.

All 34 local tests passed, including preference, opt-out, registration, local prefill, and migration. Live testing remains pending.

## Upgrade existing Version 12 deployment to v13 (only if not already upgraded)

Replace these six files in GitHub:
- functions/api/[[path]].js
- lib/core.js
- public/app.js
- public/index.html
- public/sw.js
- package.json

No D1 migration is required. No new email service or domain is required. Email notifications default OFF regardless of any existing Resend credentials. Leave EMAIL_NOTIFICATIONS unset or set it to false. If you deployed the optional reminders Worker, disable its cron or redeploy it with the updated worker.js and lib/core.js and notifications off, otherwise an older Worker can still send messages.

Players sign in instantly using name and email. First sign-in registers the canonical email and name; later sign-ins must match the registered name (case and whitespace insensitive). Existing names, email identities, remembered sessions, bookings and verified flags are preserved, but the flag is no longer required. Sign-in does not send emails. New accounts are stored as unverified. Old verification links and endpoints are disabled. Obsolete pending verification emails are discarded by the email processing routine. Existing non-verification pending notifications are retained but paused; if email is enabled later, they may be sent, so review outstanding mail first.

**Security decision:** email verification is intentionally removed by request. Anybody knowing the registered name and email can impersonate the player and see or manage their bookings. A first registrant may claim an email without owning it. The app is suitable only for a trusted group and is not recommended for public or sensitive use. Admin remains separately password-protected, and one-booking-per-day rules are unchanged.

In v13 optional notifications were a global setting (v14 adds personal preferences). Enable EMAIL_NOTIFICATIONS=true only after configuring a working Resend sender and API key. When disabled, no new booking notifications are queued, and bookings and waiting lists work normally; players should check My bookings and event availability themselves. Admin Email status indicates whether mail is enabled. No Gmail migration was necessary.

All 32 local tests passed; verify on Cloudflare and close/reopen the PWA. Test a new golfer signing in, a booking made for someone else, repeat booking rejection, and Admin Email status.

## Upgrade existing Version 11 deployment to v12 (only if not already upgraded)

Replace public/app.js, public/sw.js and package.json in GitHub. No new D1 migration, API or Cloudflare settings changes are required. Verify deployment and reopen the PWA.

An unlocked Admin can select an active Upcoming event, choose View tee times and select Book early for an available tee group. The event remains Upcoming for public players until the configured booking opening date and time. This clarifies the already-supported Admin booking permission; capacity and one booking per player per day continue to apply. Drafts and cancelled events cannot accept bookings. Existing Admin access for other active statuses remains unchanged.

If v11 has not been deployed, follow the v11 D1 migration instructions below and replace the four listed files using the v12 package.

All 30 local tests passed, including Admin early booking, public access restriction, capacity, daily uniqueness and the Book early action. Live device testing pending.

## Upgrade existing Version 10 deployment to v11 (only if not already upgraded)

1. Pause booking activity, export a private JSON backup in Admin and record a D1 Time Travel bookmark.
2. In the existing D1 Console check for existing duplicates:

   ```sql
   SELECT e.date, LOWER(b.email) AS player_email, COUNT(*) AS bookings
   FROM bookings b JOIN events e ON e.id=b.event_id
   WHERE e.status='active'
   GROUP BY e.date, LOWER(b.email)
   HAVING COUNT(*) > 1;
   ```

   Expect no rows. If any are found, resolve them manually in Admin before proceeding. Do not automatically delete bookings or historical records. The migration itself preserves all rows.
3. In the same D1 console run the three complete CREATE TRIGGER statements from `migration_v11.sql` individually (each includes its BEGIN … END body). Keep previous migrations intact; do not rerun them. These are idempotent trigger additions, not table replacements.
4. Verify all three triggers exist:

   ```sql
   SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE '%_v11' ORDER BY name;
   ```

   Expected: bookings_day_insert_v11, bookings_day_update_v11, events_day_update_v11.
5. Replace these four GitHub files:
   - functions/api/[[path]].js
   - public/app.js
   - public/sw.js
   - package.json

   Keep migration_v11.sql and the updated schema.sql for future installation records.
6. Verify Cloudflare deployment and reopen the PWA. Test two separate events on the same day with the same player email, then a different date. Cloudflare settings and bindings are unchanged.

One active booking per player per Sydney event date, regardless of event, Comp, tee time, starting hole, or the creator of that booking. The player's canonical email identifies them, not the displayed name. Admin bookings are subject to the same rule; a multi-player request containing a duplicate is rejected as a whole. Cancelled events and deleted bookings free the date. Editing the existing player's tee time is allowed. Changing an event date or reactivating a cancelled event is blocked if it causes a duplicate. Database triggers protect against simultaneous booking requests. Drafts cannot accept bookings. The waiting list is not a booking; a player with a booking on that date cannot newly join another waitlist on the date or get vacancy notices for it while already booked (existing waitlist entries are retained). There is no automatic waitlist promotion.

Backups retain the v8 format; attempts to restore conflicting active bookings are rejected atomically. Historical duplicate rows, if present when installing the triggers, are not automatically removed; resolve them before deployment. The upgrade does not alter any values or delete any existing records.

All 28 local tests passed, including direct SQLite enforcement, migration, atomic restore rejection and API behavior. Live testing pending.

## Upgrade existing Version 9 deployment to v10 (only if not already upgraded)
Replace public/app.js, public/sw.js, lib/core.js and package.json in GitHub. If using the optional reminder Worker, redeploy it with the updated core.

Event Description is now labelled Comp in Create, Edit and Copy Event, the public calendar filter, CSV exports, booking emails and validation. Existing values and the internal course field are unchanged. No D1 migration or settings changes are needed. Verify deployment and reopen the PWA. All 26 local tests passed; live testing pending.

## Upgrade existing Version 8 deployment to v9 (only if not already upgraded)
Replace the following three files in the existing GitHub repository:
- public/app.js
- public/sw.js
- package.json

No D1 migration, backend change, or configuration change is needed. Verify Cloudflare deployment and reopen the PWA.

Copy Event now offers Create event or Save draft. Save draft creates a separate, unpublished event or weekly series with the selected repeat count. No bookings are copied, the original event remains unchanged, and the draft does not reserve tee times. Publishing later checks availability through the existing v8 workflow.

All 25 local tests passed. Live deployment and device testing are pending.

## Upgrade existing Version 6 or 7 deployment to v8 (only if not already upgraded)
1. Pause booking activity, export a private JSON backup in Admin and record a D1 Time Travel bookmark.
2. Apply migration_v8.sql once only to the existing D1 database. Execute the two ALTER TABLE statements and the UPDATE statement separately in the console. Verify PRAGMA table_info(events) lists is_draft and repeat_count. Existing events retain their current status; existing v6/v7 series repeat counts are populated from their remaining occurrences. Do not rerun prior migrations.
3. Replace these six GitHub files:
   - lib/core.js
   - functions/api/[[path]].js
   - public/app.js
   - public/style.css
   - public/sw.js
   - package.json
4. Verify deployment and refresh/reopen the PWA.

Event cards show Status explicitly. Edit Event offers Save draft. The review screen identifies the selected events and their new status; confirm Save draft to store it. Drafts are Admin-only, do not accept bookings or reserve tee times, and are excluded from overlap checks until published. Select Active and review changes to publish. Events with bookings or waiting-list entries cannot be converted to draft until those entries have been resolved. Internally a separate draft flag preserves the existing D1 status constraint and overlap triggers.

Copy retains repeat_count from the source's original creation (including if a linked occurrence is subsequently deleted); the new series is independently created and no bookings are copied. On upgrade, v6/v7 events use the number of linked occurrences still retained. Pre-v6 standalone events default to one. Version 8 backups preserve draft state and repeat count, and older backups can be restored.

24 local tests passed, including draft privacy, booking restrictions, conflict checks on publication, repeat count preservation, and migration. Live testing pending.

## Upgrade existing Version 6 deployment to v7 (historical; not needed when upgrading to v8)
No database migration or backend changes. Replace only public/app.js, public/sw.js and package.json.
Verify Cloudflare deployment and reopen the PWA.

Edit Event now includes Copy and Delete without opening the tee-time view first. Copy uses the current form settings, including unsaved edits, for a new independent event (repeat defaults to one; no bookings or existing series links are copied). Choose a date and save to create it. The original event remains unchanged. Delete uses the saved event ID, carries checked related occurrences to the deletion selection screen, and still requires explicit confirmation. Unsaved edits are not saved when deleting; Back to editing restores the draft. 22 local tests passed; live device testing remains pending.

## Upgrade existing Version 4 or 5 deployment (only if not already upgraded to v6)
1. Pause booking activity and save a private JSON backup from Admin; record a Time Travel bookmark.
2. Execute migration_v6.sql once, in the existing D1 database. In D1 Console run the ALTER TABLE statement and CREATE INDEX statement separately. Verify PRAGMA table_info(events) lists series_id. There are no changes to existing overlap or booking triggers. Do not rerun migrations v2/v3 if already applied.
3. Replace these five GitHub files:
   - functions/api/[[path]].js
   - public/app.js
   - public/style.css
   - public/sw.js
   - package.json
   Keep schema.sql for new installations and migration_v6.sql for upgrade records.
4. Verify Cloudflare deployment and close/reopen the PWA. Test with a three-week event series.

Admin calendar shows the selected date's events, and each card has Edit immediately before View tee times. On edit/delete, related events created in the same weekly creation operation are selectable by date, first/last tee and break. The primary event is always included; other occurrences are opt-in. Edits copy the revised settings including tee times and booking windows to the selected occurrences, which retain their own dates. Review shows original and revised tee times and capacity for each occurrence and any booking moves. Deletion requires separate explicit confirmation. Changes to selected events commit atomically and are checked for conflicts and booking capacity.

New repeated events share a series ID. Older events remain standalone because previous versions did not store a reliable series relationship. V6 JSON backups preserve series IDs; older backups restore without series links.

Conflict suggestions include an existing event's available break even if other full-duration options are available. They can also add/extend a break to leave room for an overlapping event if the first/last tee and capacity allow. Suggested shorter schedules display the reduced capacity. Suggestions check all selected dates and remain subject to final database validation.

21 local tests passed, including migrations, group edits/deletes, conflict suggestions, and mocked admin calendar/form checks. Live device testing remains pending.

## Upgrade existing Version 4 deployment to v5 (historical; not needed if upgrading directly to v6)
No database migration. Replace only:
- functions/api/[[path]].js
- public/app.js
- public/style.css
- public/sw.js
- package.json

Booking opening and closing show matching Australian-style dates, and closing shows Sydney time. On create/edit conflict the server returns nearby earlier/later start and last tee alternatives considering active events and breaks on every repeated date. The same interval, tee layout, capacity and break duration are preserved when a full schedule can fit (the break moves with the schedule). If no full window fits and the proposed event has no break, shorter free windows can be offered if they hold any existing players. If no appropriate alternative exists, the admin must adjust the schedule/date. Selecting a suggestion updates the form, but changes are not saved until the admin submits/reviews again. The database still rejects overlaps atomically if availability changes. 17 local tests passed; live deployment and device tests pending.

## Upgrade existing Version 3 deployment
No D1 migration is needed. Replace these four files in the existing GitHub repository:
- public/app.js
- public/sw.js
- lib/core.js
- package.json

Verify deployment and reopen the PWA. Last tee automatically rounds down to the nearest scheduled start at or before the requested cutoff. The capacity preview recalculates, and the API enforces the same rule. While editing the form, the original requested cutoff is retained if the interval changes again, unless the administrator explicitly changes the last tee. Break and conflict validation otherwise remain unchanged. 16 local tests passed (including a mocked form interaction); live device testing remains.

## Upgrade existing Version 2 deployment (only if still on v2)

**Do not recreate your database or change Cloudflare bindings, passwords or email settings.**
1. Pause bookings. Export a private JSON backup from Admin and record a D1 Time Travel bookmark.
2. In the existing D1 database execute **migration_v3.sql once only**. For Wrangler use `npx wrangler d1 execute mygolfbooking-db --remote --file=migration_v3.sql`. In D1 Console execute the full file, or each complete SQL statement in order if necessary; each CREATE TRIGGER must include its whole BEGIN…END body. Stop if any statement fails.
3. Verify `PRAGMA table_info(events);` includes max_players (default 4). Verify `SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name;` includes events_slots_update_v3, bookings_limit_insert_v3 and bookings_limit_update_v3; the two existing events_no_overlap_*_v2 triggers remain.
4. Replace these files in your existing mYGolfBooking GitHub repository, keeping paths:
   - lib/core.js
   - functions/api/[[path]].js
   - public/app.js
   - public/style.css
   - public/sw.js
   - package.json
   Keep schema.sql for fresh installations. If the optional reminder Worker is deployed, redeploy with the updated core.
5. Verify Cloudflare deployment, reopen the PWA, test creation, booking, rescheduling and conflicts. Existing bookings, dates, email identities and events are preserved. Do not run migration_v2.sql again. If still on v1, apply migration_v2.sql before migration_v3.sql.

### Create event — v3

Event name, Description (stored in the existing course field), event date, first and last tee, interval, maximum players per tee (1–12, default 4), 9 or 18 holes, starting hole 1/10/both, optional break, calculated tee times and capacity, booking opening days before date (default 6), opening time (default midnight), calculated local opening date, booking closing hours before first tee (default 0.5), calculated local closing date/time, weekly occurrences including the first (1–12), notes. Relative dates use Australia/Sydney. Closing offsets are rounded to the nearest minute.

New events reserve the period from first tee until last tee plus one interval, excluding the break; all active windows must be disjoint, regardless of starting hole or description. No starts occur inside the break, and another event can occupy it if its reserved window fits. Existing event finish is retained when editing without changing its date, schedule or break. This is a tee-time reservation rule: the administrator must verify actual course clearance. Both starting holes create separate tee groups at each clock time. When bookings already exist, capacity reductions redistribute players where possible; otherwise the edit is blocked. Repeats are created atomically and each week's opening and closing is calculated separately, including daylight saving.

Example: 08:00–10:00, interval 10 minutes, both holes, break 08:30–09:30, max 4 per tee = 7 clock times, 14 tee times/groups, 56 players. Reserved until 10:10. A second event may run within the break, for example 08:30–09:20 with 10-minute intervals.

Version 3 JSON backups retain max_players. V1 and v2 backups can still be restored; capacity defaults to 4.

Local checks: 14 tests pass, including migrations, relative timing, recurring conflicts, capacity, bookings and backup/restore. Live Cloudflare/PWA tests remain to be done.

## 1. What is included

- Calendar, date selection, multiple events per day, Comp filter, all bookings and My Bookings.
- Admin creates, copies, edits, cancels and deletes events, including up to 12 weekly occurrences.
- Start and last tee times, interval, starting hole(s), optional break, 9/18 holes, calculated reservation finish and relative booking opening/closing date/time.
- All event and booking times use Australia/Sydney (including daylight saving). Events may share a day but their active windows must not overlap, even across courses; a free break window may be used by another event.
- Configurable maximum players (default four) per tee time per starting hole; one place per normalized email per calendar day across active events. Player names are not required to be unique.
- Each player manages their booking using their registered name and email, including when someone else books for them. Original creator can manage it until the player revokes creator access. Admin can manage all bookings. Changing a booking email is not allowed; cancel and rebook with the correct address instead.
- Event edit previews keep bookings in their existing ordinal tee groups; if tee times are reduced, overflow groups are moved together where there is space, otherwise members are assigned available places. Saving a reduction is blocked if the total player count cannot fit. Admin can manually move or explicitly cancel bookings first. No booking is silently deleted. If bookings change while a preview is open, review again before saving.
- Waiting lists for full events, optional confirmation/update/cancellation emails and event change notices, email queue and audit history. When email is enabled and the player has opted in, waiting lists notify on a potential opening, first come first served (not automatic promotion).
- JSON backup/restore and CSV export. Backups contain private email addresses; keep them private and do not upload them to GitHub.
- PWA manifest, home-screen icons and service worker. The app shell can be cached, but booking data and all changes require internet. Live availability is revalidated by the server on every write; refresh or reopen an event to see others' latest changes.
- Optional scheduled Worker for retries and event reminders within 24 hours of first tee. Use it in production for dependable queued email processing.

## 2. Upload app to a new GitHub repository (phone/tablet or PC)

1. Extract this ZIP. Open the **mYGolfBooking** folder.
2. Create a **new private** repository called `mygolfbooking` in your GitHub account.
3. Upload the **contents** of this folder, not the folder itself. Keep `public`, `functions`, `lib` and `reminders` as folders. At the repository root you should see `schema.sql`, `package.json`, `README.md`, and those folders.
4. Do not modify or reuse the YGolfScoreCard repository, Cloudflare project or D1 database.
5. Do not upload real passwords, API keys, backups or a populated .dev.vars file.

If uploading through GitHub's website on a tablet, create the folders while uploading files as necessary; for a computer, use Git or GitHub Desktop and commit the extracted files.

## 3. Create your D1 database and tables

1. In your Cloudflare dashboard, open **Storage & databases → D1 SQL database** (or search for D1).
2. Create a new database named **mygolfbooking-db**.
3. Initialise the database with **schema.sql**. On a computer, from the extracted project folder:

   ```sh
   npm install
   npx wrangler login
   npx wrangler d1 execute mygolfbooking-db --remote --file=schema.sql
   ```

   You can also use the D1 dashboard Console if it accepts the complete SQL script. Paste the contents of schema.sql and run; if the console permits one statement at a time, execute the CREATE TABLE and CREATE TRIGGER statements individually, preserving the complete BEGIN…END trigger bodies.

   Confirm the database contains events, bookings, users, waitlist, sessions, challenges, outbox, audit, reminders, rate_limits and guard. The capacity, duplicate and overlap constraints/triggers are mandatory.

## 4. Create a separate Cloudflare Pages project

1. Go to **Workers & Pages → Create application → Pages → Connect to Git**.
2. Connect GitHub and select the new `mygolfbooking` repository.
3. Set the project name to `mygolfbooking` if available.
4. Choose production branch `main`, framework preset **None**, build command **blank**, output directory **public**, root directory **blank** (repository root).
5. Deploy using Git integration. Do not use the dashboard's drag-and-drop static upload because the app needs Pages Functions.
6. Choose the new project → **Settings → Bindings → Add → D1 database binding**. Variable name: **DB**. Database: **mygolfbooking-db**. Save.
7. In the project's production settings, add the following Variables and Secrets:

| Variable | Type | Value |
| --- | --- | --- |
| ADMIN_PASSWORD | Secret | Your own strong unique admin password (do not reuse the scorecard password) |
| APP_ORIGIN | Text | Exact production URL e.g. https://mygolfbooking.pages.dev (no trailing slash) |
| EMAIL_NOTIFICATIONS | Text | Optional; false by default, true to send only if configured |
| RESEND_API_KEY | Secret | Optional sending-only key from Resend |
| MAIL_FROM | Text | Optional; mYGolfBooking <bookings@YOUR-VERIFIED-DOMAIN> |

8. Redeploy so the binding and variables take effect. If your project URL differs from the example, use its real URL for APP_ORIGIN. The public app should load an empty calendar once the DB binding and schema are present. API responses should not be cached.

A new repository is included, but no Cloudflare/GitHub account or live website is created by extracting this ZIP. You must complete these steps in your own accounts.

## 5. Configure optional Resend notifications (not required for player access)

1. Create or sign in to your Resend account at https://resend.com.
2. Add a sending domain you control and verify DNS records as instructed by Resend. Do not use an arbitrary email address as the sender. The testing sender may be restricted to your own email.
3. Create a **Sending access** API key restricted to that domain, and copy it directly into your Cloudflare secret RESEND_API_KEY.
4. Set MAIL_FROM to a verified sending address, such as `mYGolfBooking <bookings@golf.example.com>`.
5. Configure APP_ORIGIN to the actual deployed HTTPS URL.
6. Set EMAIL_NOTIFICATIONS=true and redeploy. In Admin → Email status, confirm notifications are enabled, then test a booking notification. Check Resend delivery status and the recipient's spam folder.

Players verify new email addresses once. The remembered device session lasts 90 days. Signing in on another device with the same verified email recovers bookings; subsequent sign-in is not proof of identity. Mandatory verification mail is independent of optional notifications for opted-in recipients.

The app queues emails in D1 alongside the booking write, then tries to send them. Every booking is saved independently of mail delivery. Failed messages have exponential retry backoff. Admin → Email status shows pending/failed messages and can process due emails manually. Do not interpret "queued" as delivery confirmation.

## 6. Optional but recommended scheduled email Worker

Deploy this for automatic retry processing and reminders even when nobody visits the app. It uses the same new database, and does not alter Pages hosting. A computer with Node/npm is easiest. From the repository root:

```sh
npm install
cp reminders/wrangler.toml.example reminders/wrangler.toml
```

Edit reminders/wrangler.toml: set your real D1 database ID, APP_ORIGIN, MAIL_FROM and EMAIL_NOTIFICATIONS=true only if email notifications are desired. Then:

```sh
npx wrangler deploy --config reminders/wrangler.toml
npx wrangler secret put RESEND_API_KEY --config reminders/wrangler.toml
```

The cron trigger runs every five minutes, sends due queued emails, queues one event reminder for each booked player within 24 hours of first tee, and cleans up expired sessions/challenges. In the Cloudflare Worker dashboard verify the DB binding, cron trigger and secret. This separate Worker is optional for immediate emails, but is needed for automatic reminders and unattended retries. Retry emails and reminders use the same sending-service limits as booking emails.

## 7. Test with two devices

1. Open the Pages link, unlock Admin using your ADMIN_PASSWORD, create an event several days ahead with booking opening now and closing before the first tee.
2. On device A, sign in with your own name and email, and verify the email if it is new. Create a tee booking for yourself and a friend using different email addresses.
3. On device B, sign in with the friend's name and email, with their consent; verify first if necessary. The friend's booking appears under My bookings. Device B can move/cancel it and can revoke device A's creator access. Neither device should see the other's email except for bookings they are authorized to manage.
4. Fill a tee time (four different players); verify a fifth place cannot be added. Try a second booking with the same email at another tee time in the same event; it must be rejected.
5. As admin, change first tee, last tee or interval; review original and revised tee times. Save and confirm all existing players remain booked.
6. Try to create an overlapping second event on the same date; it must be rejected. Create a second event fully inside a free break window; it must be accepted. Check dual-hole capacity and labels.
7. Set a booking close date/time in the past; ordinary users cannot create/edit/cancel bookings afterward. Admin retains management permission.
8. Export a backup and CSV; verify that the emails stay private. Test restore only with a disposable test event/database. Restore replaces event/booking/waiting list data atomically, does not restore admin credentials or sessions, and does not generate notifications.
9. Android: open the production URL in Chrome and choose Install app / Add to Home screen. iOS: open in Safari, use Share → Add to Home Screen. The exact menu depends on the browser.

## 8. Local testing / project structure

```sh
npm test
```

Node.js 24+ provides built-in SQLite for the test harness. API tests use the real schema and API handlers via a local D1-compatible SQLite adapter; the test suite does not require a live Cloudflare or Resend account. For local UI preview, `node tests/preview-server.js` starts a disposable, in-memory demo at http://localhost:8712. Its sample players are fictional, and it is not the production server.

For actual Wrangler local development, create untracked .dev.vars from .dev.vars.example, configure a local D1 database ID and binding using a local wrangler configuration or --d1 when launching Pages dev. Do not commit credentials.

- `public/` — HTML, CSS, JS, icons, PWA manifest, service worker, static security headers and API routing.
- `functions/api/[[path]].js` — Pages API with server-side authorization and event/booking validation.
- `lib/core.js` — date conversion, validation, rescheduling, D1 helpers and transactional email queue.
- `schema.sql` — relational storage, uniqueness rules, capacity/overlap triggers, and revision guards.
- `reminders/` — optional scheduled Worker with config example.
- `tests/` — local automated API tests and disposable UI preview.

## 9. Version 2 design decisions and limitations

Version 2 has passed local automated tests, including a v1 database migration, but has not been deployed or tested against your production database. The SQLite adapter tests transaction and trigger logic but does not replace a production D1 smoke test. Player identity is now self-declared name and email, no password or ownership verification; this is not secure authentication. Creator access is revocable; admin access is a separate shared password. Bookings and player names are visible to anyone with the website link, so only publish with players' consent. Individual email addresses and backups are private. If the site link must remain restricted, consider Cloudflare Access later (this would change the no-login viewing model). The calendar uses Sydney time; no concurrent overlapping active event windows across courses, except free break windows as described above. No automatic tee swaps or forced cancellation on shrinking capacity. No payments, push notifications, SMS, scorecard integration or automatic social-event announcements in this version.

Official deployment references:
- https://developers.cloudflare.com/pages/functions/get-started/
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://resend.com/docs/dashboard/api-keys/permissions
