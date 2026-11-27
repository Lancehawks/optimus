# Optimus

Optimus is the private, invite-only workspace for the Lancehawks team: projects, tasks, notes, schedules, resources, whiteboards, and collaboration in one place.

## Local setup

1. Copy `.env.example` to `.env.local` and replace every placeholder.
2. Install dependencies with `npm install`.
3. Apply the database with `npm run db:migrate`.
4. Start the app with `npm run dev` and open `/` to sign in.
5. Create your first account with an invitation: `npm run invite -- you@example.com` prints a single-use link.

## Access is invite-only

There is no public sign-up page. `/` is the sign-in screen, and `/login`, `/signup` and `/contact` redirect to it.

- Signed-in members invite people from **Settings → Invitations**. When Resend is configured the link is emailed; it is always shown to the inviter so it can be shared directly.
- `npm run invite -- person@example.com` issues an invitation from the command line (useful for the first member or when nobody is signed in). It needs `DATABASE_URL` and uses `NEXT_PUBLIC_SITE_URL` to build the link.
- An invitation is bound to one email, works once, and expires after seven days. Only a SHA-256 hash of the token is stored. Issuing a new invitation for the same email revokes the previous link.
- `POST /api/auth/signup` requires `{ token, fullName, password }`. The account email always comes from the invitation, never from the request. Requests without a valid pending invitation receive `403`.
- `GET /api/auth/invitation?token=…` lets the `/invite` page confirm a link before showing the form. Unknown, used, revoked and expired links return the same `404`.
- Project collaborators must already have an account; invite them to the workspace first.

## Design system

The interface follows one system described in [docs/design-system.md](docs/design-system.md): warm neutrals, a single ultramarine accent, Geist and Geist Mono for the interface, Instrument Serif for titles, and light/dark modes that follow the device by default. The signed-out screens carry the Lancehawks crest and are always light.

## Release verification

Run `npm run verify` before a release. It runs linting, tests, the production build, and the production dependency audit. CI runs the same checks for every pull request.

The public readiness endpoint is `GET /api/health`. In production it stays unhealthy until all of these are configured:

- the database
- the token-encryption key
- the public URL
- password-reset email delivery
- the mobile OAuth return origin
- the Android app-association file (Apple's too, but only once an iOS app's identity is set)

`GET /api/health/live` is the liveness check for the container: it answers whenever the server is up.

Before the first production deployment:

1. Set every required value from `.env.example` in the hosting provider's secret manager.
   The application uses `DATABASE_URL` and also accepts Vercel's standard `POSTGRES_URL` as a fallback; never point either production variable at `localhost`.
   `DB_CONNECTION_TIMEOUT_MS` defaults to 15 seconds so an idle serverless database has time to wake before the first request fails.
2. Run `npm run db:migrate` followed by `npm run db:verify`.
3. Take a verified database backup, run `npm run tokens:verify`, and use `npm run tokens:encrypt` if token migration is required.
4. Deploy the verified commit and run `npm run prod:verify` against its production URL.

## Deploying with Coolify

Optimus runs as a single Docker container built from the repository's `Dockerfile`. These steps are for Coolify on a VPS such as a Hostinger KVM.

1. **Create the app.** In Coolify, add a new resource: **Application → GitHub** (connect the private repository through Coolify's GitHub App). Pick the branch, then:
   - set **Build Pack** to **Dockerfile**
   - set **Ports Exposes** to `3000`
   - set the domain, for example `https://optimus.lancehawks.com`

   Point the domain's DNS A record at the server. Coolify obtains the HTTPS certificate.
2. **Set the environment variables** from `.env.example`. Mark `NEXT_PUBLIC_SITE_URL` as a **Build Variable** as well, because the browser bundle inlines it. Everything else is runtime only, and the build never needs the database.
3. **Health check.** The image declares one against `/api/health/live`. If you configure Coolify's own health check, use that same path and port 3000. Don't use `/api/health` there: it reports configuration readiness, and a container restart can't fix configuration.
4. **Deploy.** Each container start applies database migrations first (the same script as `npm run db:migrate`), then starts the server. Migrations take an advisory lock, so overlapping containers during a redeploy are safe.

Notes:

- **The server runs the push job every minute itself**, so no cron is needed. One replica is enough; more are safe because every step is idempotent, just redundant. Set `PUSH_SCHEDULER=off` only if something else calls `/api/jobs/push`.
- **Client IP.** Rate limits and the sessions list read the address from `CLIENT_IP_HEADER`. The default `x-real-ip` is the header Coolify's default proxy (Traefik) sets. If you switched Coolify to Caddy, use `x-forwarded-for`. If DNS is proxied through Cloudflare (orange cloud), use `cf-connecting-ip`. After deploying, check that **Settings → Sessions** shows your real IP.
- **Database.** Either keep the hosted database (`DATABASE_URL`) or add PostgreSQL 17 on the same server as a Coolify database resource, with scheduled backups to S3-compatible storage. With the every-minute job, a scale-to-zero database such as Neon never suspends.
- **Uploads** keep using Vercel Blob through `BLOB_READ_WRITE_TOKEN`, which works from any host. Vercel Analytics is only loaded on Vercel.
- **The release identifier** in `/api/health` and logs comes from `SOURCE_COMMIT`. Enable **Include Source Commit in Build** in Coolify to fill it.
- **Moving the domain** to a new server changes nothing else, as long as `NEXT_PUBLIC_SITE_URL`, `GOOGLE_REDIRECT_URI` and `MOBILE_GOOGLE_OAUTH_RETURN_URL` keep the same origin. If the origin changes, update all three, plus the redirect URI in the Google Cloud console.

## Database operations

- `npm run db:migrate` applies the baseline and ordered, checksum-protected migrations under `migrations/`.
- `npm run db:verify` checks a database for required tables, broken relationships, invalid token hashes, and duplicate default calendars.
- To verify a restored backup, set `VERIFY_DATABASE_URL` to the restored database before running `npm run db:verify`. Never treat an untested backup as recoverable.

## Mobile API authentication

Mobile requests use the same server-side sessions as the web app. Send `X-Optimus-Client: mobile` on authentication requests. Mobile signup also requires an invitation `token` (see "Access is invite-only"). Successful mobile login and signup responses include:

```json
{
  "user": {},
  "token": "opaque-session-token",
  "expiresAt": "2026-08-02T00:00:00.000Z"
}
```

Store the token in the platform's secure credential store and send it as `Authorization: Bearer <token>`. Plaintext tokens are never stored in PostgreSQL; sessions contain only a SHA-256 token hash.

Before `expiresAt`, rotate the credential with `POST /api/auth/refresh`, including both `X-Optimus-Client: mobile` and the current bearer token. The response contains a replacement `token` and `expiresAt`. Rotation is atomic and immediately invalidates the previous token, so clients must persist the replacement before making further API requests. A missing, expired, revoked, or already-rotated token returns `401`.

Browser login and signup keep their existing response body and seven-day `HttpOnly` cookie behavior. The refresh endpoint is mobile-only and does not create or update browser cookies.

## Account deletion

An authenticated user permanently deletes their account with `DELETE /api/auth/account` and this exact body:

```json
{
  "currentPassword": "the-current-account-password",
  "confirmation": "DELETE MY ACCOUNT"
}
```

The endpoint is rate limited, never accepts a target user ID, and returns a non-cacheable `{ "message": "Account deleted successfully" }` only after one database transaction commits. It immediately deletes the user row, credentials, password resets, sessions, Google OAuth state/connections, and all private user-owned records.

Shared work has deliberate retention semantics. An owned project with another active member transfers to its longest-standing active member; the deleting user's project-linked tasks, notes, events, whiteboards, and reading-list items transfer to the project's current owner. An owned project with no other active member is deleted. Shared project activity and author references remain for collaboration integrity, but the deleted actor becomes anonymous (`NULL`). No application profile, email, password hash, or deletion tombstone is retained. Infrastructure logs and database backups remain subject to the hosting provider's separate retention schedule, and URL-backed file objects require the configured storage provider's lifecycle/deletion policy.

On mobile, delete the secure local token and cached user data only after the `200` response. On the web, the endpoint also expires the auth cookie; an explicit mobile response does not emit `Set-Cookie`.

The public account-deletion resource is `GET /account-deletion`. It documents these semantics, offers the same password-confirmed deletion form to a signed-in user, and gives an unauthenticated visitor a sign-in path. The Settings page and the sign-in screen footer link to it.

Changing a password through `PUT /api/auth/profile` requires the current password, is rate limited, and transactionally deletes every session except the exact session making the request. The retained session keeps its existing opaque credential, so the web and mobile response contract does not change; revoking the other session rows also removes pending OAuth flows.

## Notifications and push

The notification center lists project invitations, accepted invitations, **event reminders** and the **morning agenda**. Ordinary project activity stays in the project history and does not create notifications.

The same notifications are delivered as pushes to every device a member turns on:

- **Android app** (`mobile/`): through Expo's push service (FCM). See `mobile/README.md`.
- **Browsers and the installed web app**: through Web Push (VAPID). This is the iPhone path. Install Optimus from Safari with **Share → Add to Home Screen**, open it, and turn on push in **Settings → Notifications**. iOS 16.4 or later only offers push to home-screen apps.

How it works:

- Devices register with `POST /api/notifications/push` (`GET` for status, `DELETE` to stop). A registration belongs to the session that made it: signing out, revoking the session, or its expiry removes it.
  - Destinations are stored encrypted with `TOKEN_ENCRYPTION_KEY`.
  - Web Push endpoints must belong to a browser push service. The server never posts to other hosts.
- The server runs the push job every minute itself (`src/lib/push/scheduler.js`, started from `src/instrumentation.js` in production). Each run:
  1. Creates due reminders for every active member:
     - One per event occurrence, `reminderLeadMinutes` before it starts (default 10). Covered events are the member's own and project events they can see, but not teammates' focus or time blocks.
     - One agenda per day at `dailyAgendaTime` (default 08:00, in the member's time zone). It is skipped on empty days.
  2. Sends every pending push.
  3. Retries temporary failures with backoff.
  4. Reads Expo receipts and deletes devices that were uninstalled or unsubscribed.
- Pushes not sent within an hour are dropped. Each step is idempotent: reminders carry a per-member `dedupe_key`, and deliveries are unique per notification and device.
- Invitation pushes go out right after the response (`after()`). The job's sweep catches any that were missed.
- Members choose reminders, lead time, agenda time, invitation pushes, lock-screen previews and sound in **Settings → Notifications**. `PUT /api/notifications/preferences` merges partial updates.
- **Send test** in Settings pushes to all of the member's devices and reports each push service's answer.

Configuration:

- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and optionally `VAPID_SUBJECT`.
  - Generate the keys once with `npx web-push generate-vapid-keys`.
  - Rotating them makes every browser re-subscribe on its next visit.
- `PUSH_SCHEDULER`: leave empty. Set it to `off` to stop the server running the job, for example when an external scheduler calls `GET /api/jobs/push` every minute instead.
- `CRON_SECRET`: 16+ random characters. Needed only for calling `GET /api/jobs/push` (with `Authorization: Bearer $CRON_SECRET`); the endpoint refuses every call when it's unset.
- `EXPO_PUSH_ACCESS_TOKEN`: only needed if "enhanced push security" is on in the Expo project.
- Each run touches the database, so a scale-to-zero Postgres stays awake.

## Mobile Google Calendar OAuth

The Google redirect URI remains the server callback, `GET /api/google/callback`. To start a mobile connection, call `GET /api/google/auth` with both `X-Optimus-Client: mobile` and `Authorization: Bearer <session-token>`. The response is:

```json
{
  "url": "https://accounts.google.com/...",
  "expiresAt": "2026-08-02T00:00:00.000Z"
}
```

Open `url` in the system authentication browser. The authorization request uses PKCE and an opaque random state whose SHA-256 hash is stored for ten minutes; the verifier is encrypted at rest. State is consumed atomically before the Google code exchange, so expired, cancelled, or replayed flows must start again.

After the server stores the encrypted Google credentials and attempts the initial synchronization immediately, it redirects to the single configured HTTPS Universal Link/App Link:

```text
https://your-verified-app-domain.example/mobile/oauth/google?status=connected
https://your-verified-app-domain.example/mobile/oauth/google?status=error&reason=invalid_state
```

Allowed error reasons are `access_denied`, `connection_failed`, `invalid_state`, and `oauth_error`. Redirects never contain an Optimus token, Google token, user ID, authorization code, state, or client-provided return URL. Treat the query status only as a UI hint; after the app resumes, verify the outcome with authenticated `GET /api/google/status`.

Set `MOBILE_GOOGLE_OAUTH_RETURN_URL` to the exact verified HTTPS URL ending in `/mobile/oauth/google`. Its origin must exactly match the HTTPS `NEXT_PUBLIC_SITE_URL`. The backend rejects non-HTTPS URLs, credentials, fragments, query strings, other paths, mismatched origins, and all request-supplied return targets.

The same origin serves the native trust records directly, without redirects:

- `GET /.well-known/apple-app-site-association` is generated from `MOBILE_APPLE_TEAM_ID` and `MOBILE_IOS_BUNDLE_ID`.
- `GET /.well-known/assetlinks.json` is generated from `MOBILE_ANDROID_PACKAGE_NAME` and the comma-separated `MOBILE_ANDROID_SHA256_FINGERPRINTS`.

Both records authorize only `/mobile/oauth/google*`. Invalid or missing values produce `503` with `Cache-Control: no-store`; there are no baked-in app IDs or certificate fingerprints. Set the iOS Associated Domains entitlement to `applinks:<production-host>`. Set the Android verified HTTPS intent filter to the same host with `pathPrefix` `/mobile/oauth/google`; this static path restriction is required for Android 14 and earlier, while the served relation extension applies the same restriction on Android 15 and later. Use the Play App Signing certificate fingerprint for store builds; a release supporting more than one signing certificate may list each fingerprint separated by a comma.

Before submitting either store build, fetch both public endpoints over HTTPS, confirm they return `200` with `application/json` and no redirect, and confirm `GET /api/health` returns `200`.

The existing web flow remains `GET /api/google/auth` with cookie authentication and still returns `{ "url": "..." }`; it now receives the same opaque one-time state and PKCE protection.

Connecting Google, opening the Calendar page, or pressing Sync reconciles calendars and events immediately. Optimus first pushes pending local changes to Google and then imports Google changes. The Google primary calendar becomes the default, so new events are pushed immediately after the local transaction commits. Google sync has no cron worker or deferred integration queue. Deliberately selected local-only calendars never push events to Google.

## Required production services

- PostgreSQL with TLS and automated backups
- Resend credentials for password reset mail
- Google OAuth credentials and a verified mobile App/Universal Link when Calendar integration is enabled
- A long-running server or container (the push job runs inside it), VAPID keys for Web Push, and Firebase/EAS credentials for the Android app

Keep `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `VAPID_PRIVATE_KEY`, database credentials, OAuth credentials, and mail keys in the hosting provider’s secret manager (Coolify's environment variables). Do not commit `.env.local`.
