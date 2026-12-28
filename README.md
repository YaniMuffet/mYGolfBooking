# mYGolfBooking — Version 1.0 (Cloudflare Pages + D1)

A standalone golf booking PWA, separate from YGolfScoreCard. No password login is required for ordinary users. All visitors can see events, tee groups and player names. A verified email and remembered device session are required to reserve/manage places. Never use an email typed into a form as proof of identity.

## 1. What is included

- Calendar, date selection, multiple events per day, course filter, all bookings and My Bookings.
- Admin creates, copies, edits, cancels and deletes events, including up to 12 weekly occurrences.
- Start and last tee times, interval, starting hole, 9/18 holes, separate event finish time, and booking opening/closing date/time.
- All event and booking times use Australia/Sydney (including daylight saving). Events may share a day but may not overlap, even across courses; one event can start exactly as the previous one finishes.
- Four players maximum per tee time; one place per normalized email per event. Player names are not required to be unique.
- Each player owns their booking by verified email, including when someone else books for them. Original verified creator can manage it until the player revokes creator access. Admin can manage all bookings. Changing a booking email is not allowed; cancel and rebook with the correct address instead.
- Event edit previews keep bookings in their existing ordinal tee groups; if tee times are reduced, overflow groups are moved together where there is space, otherwise members are assigned available places. Saving a reduction is blocked if the total player count cannot fit. Admin can manually move or explicitly cancel bookings first. No booking is silently deleted. If bookings change while a preview is open, review again before saving.
- Waiting lists for full events, individual confirmation/update/cancellation emails, event change notices, email queue and audit history. Waiting lists notify on a potential opening, first come first served (not automatic promotion).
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
| RESEND_API_KEY | Secret | Sending-only key from Resend |
| MAIL_FROM | Text | mYGolfBooking <bookings@YOUR-VERIFIED-DOMAIN> |

8. Redeploy so the binding and variables take effect. If your project URL differs from the example, use its real URL for APP_ORIGIN. The public app should load an empty calendar once the DB binding and schema are present. API responses should not be cached.

A new repository is included, but no Cloudflare/GitHub account or live website is created by extracting this ZIP. You must complete these steps in your own accounts.

## 5. Configure Resend email (required for ordinary player access)

1. Create or sign in to your Resend account at https://resend.com.
2. Add a sending domain you control and verify DNS records as instructed by Resend. Do not use an arbitrary email address as the sender. The testing sender may be restricted to your own email.
3. Create a **Sending access** API key restricted to that domain, and copy it directly into your Cloudflare secret RESEND_API_KEY.
4. Set MAIL_FROM to a verified sending address, such as `mYGolfBooking <bookings@golf.example.com>`.
5. Configure APP_ORIGIN to the actual deployed HTTPS URL.
6. Redeploy; in the app open Admin → Unlock admin → Email status. Confirm configured, then test a verification request. Check Resend delivery status and the recipient's spam folder.

Verification links are valid for 20 minutes, usable once, and must be confirmed in the app. The verified device is remembered for 90 days. A user can repeat verification on a new device with the same email to recover their bookings. They do not need a password or manual account registration. No email service = users can still view bookings, but cannot verify identity or manage bookings; there is deliberately no insecure bypass.

The app queues emails in D1 alongside the booking write, then tries to send them. Every booking is saved independently of mail delivery. Failed messages have exponential retry backoff. Admin → Email status shows pending/failed messages and can process due emails manually. Do not interpret "queued" as delivery confirmation.

## 6. Optional but recommended scheduled email Worker

Deploy this for automatic retry processing and reminders even when nobody visits the app. It uses the same new database, and does not alter Pages hosting. A computer with Node/npm is easiest. From the repository root:

```sh
npm install
cp reminders/wrangler.toml.example reminders/wrangler.toml
```

Edit reminders/wrangler.toml: set your real D1 database ID, APP_ORIGIN and MAIL_FROM. Then:

```sh
npx wrangler deploy --config reminders/wrangler.toml
npx wrangler secret put RESEND_API_KEY --config reminders/wrangler.toml
```

The cron trigger runs every five minutes, sends due queued emails, queues one event reminder for each booked player within 24 hours of first tee, and cleans up expired sessions/challenges. In the Cloudflare Worker dashboard verify the DB binding, cron trigger and secret. This separate Worker is optional for immediate emails, but is needed for automatic reminders and unattended retries. Retry emails and reminders use the same sending-service limits as booking emails.

## 7. Test with two devices

1. Open the Pages link, unlock Admin using your ADMIN_PASSWORD, create an event several days ahead with booking opening now and closing before the first tee.
2. On device A, verify your own email by opening the verification link on that device. Create a tee booking for yourself and a friend using different email addresses.
3. On device B, verify the friend's email. The friend's booking appears under My bookings. Device B can move/cancel it and can revoke device A's creator access. Neither device should see the other's email except for bookings they are authorized to manage.
4. Fill a tee time (four different players); verify a fifth place cannot be added. Try a second booking with the same email at another tee time in the same event; it must be rejected.
5. As admin, change first tee, last tee or interval; review original and revised tee times. Save and confirm all existing players remain booked.
6. Try to create an overlapping second event on the same date; it must be rejected. Create a non-overlapping second event.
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

## 9. Version 1 design decisions and limitations

This is a first working source release, not yet deployed or tested with a real Cloudflare account or live Resend delivery. The SQLite adapter tests transaction and trigger logic but does not replace a production D1 smoke test. Email is the sole identity, no password for players. Creator access is revocable; admin access is a separate shared password. Bookings and player names are visible to anyone with the website link, so only publish with players' consent. Individual email addresses and backups are private. If the site link must remain restricted, consider Cloudflare Access later (this would change the no-login viewing model). The calendar uses Sydney time; no concurrent overlapping events across courses. No automatic tee swaps or forced cancellation on shrinking capacity. No payments, push notifications, SMS, scorecard integration or automatic social-event announcements in this version.

Official deployment references:
- https://developers.cloudflare.com/pages/functions/get-started/
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://resend.com/docs/dashboard/api-keys/permissions
