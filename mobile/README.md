# Optimus for Android

The Optimus Android app: Expo SDK 58, Expo Router and EAS Build. It talks to the same Next.js API as the web app, using the mobile session contract in the root `README.md`.

**Status (phase 2):** the daily-use screens work against the live API:

- **Today:** the agenda (events, day-plan blocks, tasks due), routines to tick off, tasks needing attention, and the next few days.
- **Morning review:** today's schedule and tasks due, then add, adjust or skip the day plan. Snoozing sets a local reminder, and the morning agenda push opens the review.
- **Tasks:** quick capture with the web's parser ("Call Sam friday high"), filters by status and project, search, and a task screen. The task screen edits status, priority, due date, project and estimate, and handles subtasks, focus blocks in free time, and deleting.
- **Calendar:** agenda, day and week views. You can create and edit events, set an event's status, and connect and sync Google Calendar.
- **Notes:** notebooks, pinned notes, search, and the web's BlockNote editor with autosave and conflict handling.
- **Notifications:** the list, plus accepting or declining project invitations.
- **Push and settings:** as in phase 1.

## How push works

1. The app asks for notification permission, gets an Expo push token, and registers it with `POST /api/notifications/push`. The registration is tied to the app's session, so signing out stops pushes to the phone.
2. The server's every-minute push job (it runs inside the server; see the root `README.md`) does the rest:
   - It creates event reminders and the morning agenda.
   - It sends them, along with project invitations, through Expo's push service (FCM underneath).
   - It checks Expo's receipts and drops uninstalled devices.
3. Tapping a push opens the matching screen and marks the notification read.

Reminders go to the **Reminders** Android channel (high importance) and everything else to **Project updates**. You can change the sound for each channel in Android settings.

## One-time setup

You need a free [Expo](https://expo.dev) account and a [Firebase](https://console.firebase.google.com) project. Android push requires FCM, even outside the Play Store.

1. Install dependencies and sign in to EAS:
   ```sh
   cd mobile
   npm install
   npx eas-cli@latest login
   npx eas-cli@latest init
   ```
   `eas init` prints a project ID. Paste it into `EAS_PROJECT_ID` in `app.config.ts`. If it also prints an `owner`, add `owner: "<name>"` to the config.
2. In Firebase, add an Android app with package name `com.lancehawks.optimus`. Download its `google-services.json` into `mobile/`. This file is safe to commit.
3. In Firebase go to **Project settings → Service accounts → Generate new private key**. Upload the key to EAS:
   ```sh
   npx eas-cli@latest credentials
   ```
   Choose **Android → production → Google Service Account → Push Notifications (FCM V1) → Upload a new service account key**. Don't commit the key file; `.gitignore` covers the usual names.
4. On the server (Coolify environment variables), set:
   - `MOBILE_ANDROID_PACKAGE_NAME=com.lancehawks.optimus`
   - `MOBILE_ANDROID_SHA256_FINGERPRINTS`: the **SHA-256** fingerprint of the signing key EAS created. Find it with `npx eas-cli@latest credentials` → Android → Keystore. This verifies the Google Calendar App Link.
   - `MOBILE_GOOGLE_OAUTH_RETURN_URL=https://optimus.lancehawks.com/mobile/oauth/google`

   Redeploy. The container applies the database migration when it starts.

## Building and installing (APK, no Play Store)

```sh
npx eas-cli@latest build --platform android --profile preview
```

EAS builds in the cloud and gives a download link and QR code. Open it on each phone, allow **Install unknown apps** for the browser when Android asks, and install. To update:

- **JavaScript-only changes** ship without reinstalling: `npx eas-cli@latest update --channel preview`.
- **Native changes** (new Expo modules, app config, version bumps) need a new build and reinstall.

If you later publish through Google Play (an internal testing track handles up to 100 testers with Play's automatic updates), use the `production` profile. That produces an `.aab`. Also add Play's **app signing** SHA-256 fingerprint to `MOBILE_ANDROID_SHA256_FINGERPRINTS`, comma-separated.

## Development

Remote push doesn't work in Expo Go, so use a development build:

```sh
npx eas-cli@latest build --platform android --profile development   # once; install the APK
npx expo start --dev-client
```

Point the app at another server with `EXPO_PUBLIC_API_URL=https://… npx expo start --dev-client`.

The app reuses a few dependency-free modules from the web app's `src/lib`: date and time zone handling, the quick capture parser, time blocking and event display. It imports them as `@shared/<file>.js`. `metro.config.js` watches that folder, and `tests/mobile-app.test.cjs` (in the root `npm test`) checks they stay importable.

### The note editor

Notes open in the same BlockNote editor as the web, running in a web view (an [Expo DOM component](https://docs.expo.dev/guides/dom-components/), `src/components/notes/NoteEditor.tsx`). Notes therefore keep their exact blocks. Things to know:

- **No syntax highlighting.** Code shows plain on the phone. The highlighter's grammars would more than double the editor's 3.6 MB bundle. The language list (`codeLanguages.json`) must still match the web's, because BlockNote refuses unknown languages. A test checks that it matches.
- **Bundle splitting is off.** `metro.config.js` sets `EXPO_NO_BUNDLE_SPLITTING`, because the DOM export can't place BlockNote's split chunks.
- **Saving.** Edits save 0.6 seconds after you stop typing, with the revision they were based on. If someone changed the note meanwhile, the app asks whether to keep your version or theirs; keeping yours saves the replaced version to the note's history. Leaving the note waits for pending saves.
- **Web-only features.** Attachments, `@` mentions and writing help are web-only for now. Existing mentions show and open their task or note.

Checks before committing:

```sh
npm run typecheck
npm run lint
npm run doctor
```

## Layout

```
app.config.ts         app identity, Android App Link, notification icon
eas.json              build profiles: development, preview (APK), production (AAB)
assets/               icons, generated by ../scripts/generate-app-icons.mjs
metro.config.js       shares ../src/lib modules; one-file DOM bundles
src/app/              screens (Expo Router)
  _layout.tsx         providers, sign-in gate, push tap handling
  sign-in.tsx
  (tabs)/             Today, Tasks, Calendar, Notes, More
  task/[id].tsx       task details, subtasks, scheduling
  event/[id].tsx      event details and status
  event/edit.tsx      new or edited event
  note/[id].tsx       note editor screen
  notifications.tsx   notifications and invitations
  review.tsx          morning review and day plan
  mobile/oauth/google.tsx   Google Calendar sign-in result (App Link)
src/auth/             session state
src/data/             TanStack Query hooks per area (tasks, calendar, notes, …)
src/lib/              API client, session storage, time zones, pickers, theme, types
src/push/             channels, registration, tap routing
src/components/       shared UI, task rows, quick capture, time grid, note editor
```
