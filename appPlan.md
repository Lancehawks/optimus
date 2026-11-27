# Optimus Mobile App Plan

## Overview

Optimus on phones, for the Lancehawks team (4–5 people). Two routes, both connected to the existing Next.js API, database and sessions:

| Platform | How | Why |
|---|---|---|
| **Android** | Native app in `mobile/` (Expo + React Native), installed as an APK built by EAS | Full native experience and push through FCM; no Play Store review needed for a small team |
| **iPhone** | The web app installed from Safari (**Share → Add to Home Screen**) with Web Push | Needs no Apple Developer account. A free Apple ID can sideload a dev build, but it expires every 7 days and can't receive push. iOS 16.4+ gives home-screen web apps real push. |

A native iOS build can come later from the same Expo code if an Apple Developer account is ever added.

**Modules:** Today (with Routines), Tasks, Calendar, Notes, Projects, Sprints, Library, Assistant, Notifications, Settings. Whiteboards stay view-only on phones; the Founder Lobby and Admin stay web-only.

---

## Decisions

- **Distribution:** sideloaded APK from `eas build --profile preview`. JavaScript fixes ship over the air with `eas update`. If update friction grows, move to Play Console's internal testing track (the organization account is exempt from the 12-tester rule). The `production` profile already builds the `.aab`.
- **Push:** real-time and server-driven, one pipeline for Android (Expo push → FCM) and web/iPhone (Web Push). See the root `README.md`, "Notifications and push".
- **Notes:** the web stores BlockNote JSON (`notes.content_blocks`) with HTML alongside. The app will run the actual BlockNote editor inside an Expo DOM component (`'use dom'`), so notes round-trip exactly. A TipTap-based native editor would lose formatting.
- **Session token:** `expo-secure-store` (Android Keystore), not MMKV.

---

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | Expo SDK 58, React Native 0.88, React 19.3, TypeScript |
| Navigation | Expo Router (`mobile/src/app`), bottom tabs and stack |
| Data | TanStack Query (mirrors the web hooks in `src/hooks`) |
| Auth storage | `expo-secure-store` |
| Push | `expo-notifications`, with Android channels "reminders" and "updates" |
| Rich text | BlockNote through an Expo DOM component |
| Shared code | Pure modules from `src/lib` (`@shared/*`): time zones, quick capture, time blocking |
| Icons | `@expo/vector-icons` (Feather) |
| Build | EAS Build and EAS Update |

---

## Design

Follows `docs/design-system.md`: warm neutrals, a single ultramarine accent (`#3346d3`; `#5f70f3` in dark mode), and light/dark following the device. The tokens live in `mobile/src/lib/theme.ts`. Icons are rendered from the Optimus mark by `scripts/generate-app-icons.mjs`: web app icons, the iPhone home-screen icon, the Android adaptive icon (with monochrome layer), the splash screen and the notification icon.

---

## Architecture

```
mobile/
├── app.config.ts           identity, App Link for Google OAuth, notification icon
├── eas.json                development / preview (APK) / production (AAB)
├── src/app/                Expo Router screens
│   ├── _layout.tsx         providers, Stack.Protected sign-in gate, push tap routing
│   ├── sign-in.tsx
│   ├── (tabs)/             index (Today), tasks, calendar, notes, more
│   └── mobile/oauth/google.tsx
├── src/auth/AuthProvider.tsx
├── src/lib/                api.ts (bearer + rotation), session.ts, config.ts, theme.ts
├── src/push/push.ts        channels, registration, tap → screen mapping
└── src/components/ui.tsx
```

Server pieces added for the app and push:
- `src/lib/push/*`: subscriptions, delivery queue, reminders, Expo and Web Push senders.
- `src/app/api/notifications/push`: register, status, unregister, and `/test`.
- `src/lib/push/scheduler.js`: runs the push job every minute inside the server. `src/app/api/jobs/push` runs it on demand.
- `migrations/20261123_push_notifications.sql`.
- `src/app/manifest.js` and `public/sw.js`: the installable web app and Web Push.

---

## API Integration

The mobile session contract is implemented on the server:
- Login and signup take `X-Optimus-Client: mobile` and return `token` and `expiresAt`.
- Requests send `Authorization: Bearer`.
- `POST /api/auth/refresh` rotates the token atomically; the app persists the new token before using it.

Responses use snake_case and request bodies use camelCase, as on the web. The app's API client is `mobile/src/lib/api.ts`. Port the web's service modules from `src/services/api.js` screen by screen.

---

## Offline Strategy

**Now:** online, showing TanStack Query's cached data while it refetches. A saved session survives starting offline.

**Later:** persist the query cache, queue task completions and routine toggles offline, and replay them when back online.

---

## Build & Distribution

```
Dev build (once):   npx eas-cli@latest build -p android --profile development
Dev server:         npx expo start --dev-client
Team APK:           npx eas-cli@latest build -p android --profile preview
JS-only update:     npx eas-cli@latest update --channel preview
Play (optional):    npx eas-cli@latest build -p android --profile production
```

One-time setup (EAS project, Firebase/FCM, server variables) is in `mobile/README.md`.

---

## Implementation Phases

### Phase 1 — Foundation ✅
- [x] Expo SDK 58 app with Expo Router, TypeScript, lint and doctor checks
- [x] Sign-in, secure session storage, token rotation, sign-out
- [x] Tab shell (Today, Tasks, Calendar, Notes, More) and theme tokens
- [x] Push: device registration, Android channels, tap routing, notification settings, test push
- [x] Server push pipeline: event reminders, morning agenda, invitation pushes, Expo receipts
- [x] iPhone path: installable web app, Web Push, Settings → Notifications
- [x] App icons, adaptive icon, notification icon
- [ ] One-time setup: EAS project ID, Firebase `google-services.json`, FCM key, server environment variables

### Phase 2 — Daily use ✅
- [x] Today: agenda (events, day plan, due tasks), routines, needs attention, coming up
- [x] Morning review: today's schedule and due tasks, apply, adjust or skip the day plan, snooze with a local reminder; the morning agenda push opens it
- [x] Tasks: list and filters (`status=open` added to the API), quick capture with the shared parser, task detail, subtasks, focus-block scheduling in free time
- [x] Calendar: agenda, day and week views, event detail and status, create and edit events, Google connect and sync
- [x] Notes: notebooks, pinned, search, the BlockNote editor as an Expo DOM component with autosave and conflict handling
- [x] Notifications screen: list, accept or decline invitations; push taps open tasks, notes, calendar days and invitations
- [ ] Not yet on the phone: note attachments, `@` mentions and writing help, code highlighting, editing a repeating event's times

### Phase 3 — Everything else
- [ ] Projects and Sprints
- [ ] Assistant
- [ ] Library: resources, flashcard study, reading list, bookmarks
- [ ] Settings: profile photo, sessions, in-app account deletion (currently opens the web page)
- [ ] Whiteboards: view-only

### Phase 4 — Polish
- [ ] Swipe actions, drag to reorder, pull to refresh, haptics
- [ ] Offline queue for task completions and routine toggles
- [ ] Loading skeletons, empty and error states

---

## API Reference

**Base URL:** `https://optimus.lancehawks.com/api`

**Authentication:** All endpoints (except account creation and login) require a valid opaque session token.
- Web: `optimus_token` cookie (`HttpOnly`, `Secure` in production, `SameSite=Lax`)
- Mobile: `Authorization: Bearer <token>` header. Mobile authentication requests also send `X-Optimus-Client: mobile`.
- Session tokens expire after seven days and are stored in PostgreSQL only as SHA-256 hashes.

**Conventions:**
- Request bodies use **camelCase** (`notebookId`, `fileUrl`, `dueDate`)
- Response objects use **snake_case** (`notebook_id`, `file_url`, `due_date`)
- All timestamps are ISO 8601 strings
- All IDs are UUID strings (except checklist/day-plan which use integer IDs)
- Errors return `{ "error": "message" }` with appropriate HTTP status

---

### Auth

#### GET /api/auth/invitation?token=…
Public preview of a workspace invitation, used before showing the sign-up form.
```
Response 200:
{
  "invitation": {
    "email": string,
    "inviterName": string | null,
    "expiresAt": timestamp
  }
}
```
Unknown, used, revoked and expired tokens all return `404`. Rate-limited per IP.

#### POST /api/auth/signup
Create an account by redeeming a workspace invitation. Access is invite-only: the account email always comes from the invitation, and requests without a valid pending invitation return `403`.
```
Request:
{
  "token": string,          // required, from the invitation link (/invite?token=…)
  "password": string,       // required, 8–128 chars
  "fullName": string        // required, max 150 chars
}

Response 201:
{
  "user": {
    "id": string,
    "email": string,
    "full_name": string,
    "avatar_url": string | null,
    "timezone": string | null,
    "preferences": object | null
  }
}
```
Sets `optimus_token` cookie (7-day session).

With `X-Optimus-Client: mobile`, the response additionally includes:
```
{
  "token": string,
  "expiresAt": timestamp
}
```

#### POST /api/auth/login
```
Request:
{
  "email": string,          // required
  "password": string        // required
}

Response 200:
{
  "user": {
    "id": string,
    "email": string,
    "full_name": string,
    "avatar_url": string | null,
    "timezone": string | null,
    "preferences": object | null
  }
}
```
Sets `optimus_token` cookie (7-day session).

With `X-Optimus-Client: mobile`, the response additionally includes:
```
{
  "token": string,
  "expiresAt": timestamp
}
```

#### POST /api/auth/refresh
Atomically rotate a valid mobile session token before it expires. Requires both `X-Optimus-Client: mobile` and `Authorization: Bearer <current-token>`. The previous token is invalid immediately after a successful response. This endpoint does not modify browser cookies.
```
Response 200:
{
  "token": string,
  "expiresAt": timestamp
}
```
Returns `401` when the token is missing, expired, revoked, or already rotated. Non-mobile requests receive `404`.

#### POST /api/auth/logout
No body required. Clears session and cookie.
```
Response 200:
{ "message": "Logged out successfully" }
```

#### DELETE /api/auth/account
Permanently delete the authenticated account. This endpoint never accepts a
user ID; it requires the current password and exact destructive confirmation.
```
Request:
{
  "currentPassword": string,
  "confirmation": "DELETE MY ACCOUNT"
}

Response 200:
{ "message": "Account deleted successfully" }
```
The transaction revokes all sessions, Google credentials,
OAuth flows, and private data. Shared projects transfer to the
longest-standing active remaining member, including project-linked content;
projects without another active member are deleted. Shared activity remains
with an anonymous actor. The response is non-cacheable. Web responses expire
the auth cookie; explicit mobile responses do not emit a cookie.

The same workflow is publicly documented and available at
`GET /account-deletion`; unauthenticated visitors receive a sign-in path.

#### GET /api/auth/me
Returns the currently authenticated user.
```
Response 200:
{
  "user": { "id", "email", "full_name", "avatar_url", "timezone", "preferences" }
}
```

#### PUT /api/auth/profile
Update profile. To change password, both `currentPassword` and `newPassword` are required.
```
Request:
{
  "fullName": string,           // optional
  "timezone": string,           // optional
  "preferences": object,        // optional
  "currentPassword": string,    // required if changing password
  "newPassword": string         // min 8 chars
}

Response 200:
{
  "user": { "id", "email", "full_name", "avatar_url", "timezone", "preferences" }
}
```

#### GET /api/auth/sessions
List all active sessions for current user.
```
Response 200:
{
  "sessions": [
    {
      "id": string,
      "device_info": string | null,
      "ip_address": string | null,
      "created_at": timestamp,
      "expires_at": timestamp,
      "is_current": boolean
    }
  ]
}
```

#### DELETE /api/auth/sessions/{sessionId}
Revoke a specific session.
```
Response 200:
{ "message": "Session revoked" }
```

#### POST /api/auth/forgot-password
Always returns success (prevents email enumeration).
```
Request:
{ "email": string }

Response 200:
{ "message": "If an account exists with that email, a password reset link has been sent." }
```

#### POST /api/auth/reset-password
```
Request:
{
  "token": string,      // reset token from email
  "password": string     // min 8 chars
}

Response 200:
{ "message": "Password reset successfully. Please sign in." }
```

---

### Tasks

#### GET /api/tasks
List tasks with filtering and sorting.
```
Query Params:
  status        string    Filter by status (todo, in_progress, on_hold, done), or "open" for every unfinished task
  priority      string    Filter by priority (low, medium, high, urgent)
  search        string    Search title & description (ILIKE)
  project_id    string    Filter by project
  include_archived  "true"|"false"  Include archived tasks (default: false)
  sort          string    "position"|"due_date"|"priority"|"created_at"|"title" (default: "position")
  order         string    "asc"|"desc" (default: "asc")

Response 200:
{
  "tasks": [
    {
      "id": string,
      "user_id": string,
      "title": string,
      "description": string | null,
      "status": "todo" | "in_progress" | "on_hold" | "done",
      "priority": "low" | "medium" | "high" | "urgent",
      "due_date": date | null,
      "project_id": string | null,
      "position": number,
      "recurrence_rule": string | null,
      "deferred": boolean,
      "is_archived": boolean,
      "parent_task_id": null,
      "created_at": timestamp,
      "updated_at": timestamp,
      "project_name": string | null,
      "project_color": string | null,
      "tags": [{ "id": string, "name": string, "color": string }],
      "subtask_count": number,
      "subtask_done_count": number,
      "dependency_count": number,
      "blocking_count": number
    }
  ]
}
```
Only returns top-level tasks (parent_task_id IS NULL).

#### POST /api/tasks
Create a new task.
```
Request:
{
  "title": string,              // required
  "description": string,        // optional
  "status": string,             // default: "todo"
  "priority": string,           // default: "medium"
  "dueDate": date,              // optional
  "projectId": string,          // optional
  "tags": [string],             // optional, array of tag IDs
  "recurrenceRule": string      // optional, "daily"|"weekly"|"monthly"
}

Response 201:
{
  "task": {
    "id", "user_id", "title", "description", "status", "priority",
    "due_date", "project_id", "position", "recurrence_rule",
    "deferred", "is_archived", "parent_task_id", "created_at", "updated_at"
  }
}
```

#### GET /api/tasks/:id
Get task with subtasks and dependencies.
```
Response 200:
{
  "task": {
    ...taskFields,
    "tags": [{ "id", "name", "color" }],
    "subtasks": [{ ...taskFields }],
    "dependencies": [{ "id", "title", "status" }]
  }
}
```

#### PUT /api/tasks/:id
Update a task. All fields optional.
```
Request:
{
  "title": string,
  "description": string,
  "status": string,
  "priority": string,
  "dueDate": date,
  "projectId": string,
  "position": number,
  "recurrenceRule": string,
  "deferred": boolean,
  "isArchived": boolean,
  "tags": [string],             // replaces all tags
  "dependencies": [string]      // replaces all dependencies
}

Response 200:
{ "task": { ...updatedTask, "tags": [...] } }
```
When status changes to "done" and task has a recurrenceRule, a new recurring task is auto-created.

#### DELETE /api/tasks/:id
```
Response 200:
{ "message": "Task deleted" }
```

#### POST /api/tasks/bulk
Bulk operations on multiple tasks.
```
Request:
{
  "action": "complete" | "delete" | "update_status" | "archive" | "reorder",
  "taskIds": [string],          // required for all except "reorder"
  "status": string,             // required if action = "update_status"
  "tasks": [                    // required if action = "reorder"
    { "id": string, "position": number }
  ]
}

Response 200:
{ "message": "5 tasks completed" }
```

#### POST /api/tasks/:id/subtasks
Create a subtask under a parent task.
```
Request:
{ "title": string }

Response 201:
{ "subtask": { ...taskFields, "parent_task_id": string, "status": "todo" } }
```

#### PUT /api/tasks/:id/subtasks
Update a subtask.
```
Request:
{
  "subtaskId": string,      // required
  "title": string,          // optional
  "status": string          // optional
}

Response 200:
{ "subtask": { ...subtaskFields } }
```

#### GET /api/tasks/:id/dependencies
```
Response 200:
{
  "dependencies": [{ "id": string, "title": string, "status": string, "priority": string }]
}
```

#### PUT /api/tasks/:id/dependencies
Replace all dependencies for a task.
```
Request:
{ "dependencies": [string] }   // array of task IDs

Response 200:
{
  "dependencies": [{ "id", "title", "status", "priority" }]
}
```

---

### Calendars

#### GET /api/calendars
List all user calendars.
```
Response 200:
{
  "calendars": [
    {
      "id": string,
      "user_id": string,
      "name": string,
      "color": string,
      "is_default": boolean,
      "is_google": boolean | null,
      "google_calendar_id": string | null,
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### POST /api/calendars
```
Request:
{
  "name": string,       // required
  "color": string       // optional, default: "#6366f1"
}

Response 201:
{ "calendar": { ...calendarFields } }
```

#### GET /api/calendars/:id
```
Response 200:
{ "calendar": { ...calendarFields } }
```

#### PUT /api/calendars/:id
```
Request:
{
  "name": string,           // optional
  "color": string,          // optional
  "is_default": boolean     // optional — if true, unsets all others
}

Response 200:
{ "calendar": { ...calendarFields } }
```

#### DELETE /api/calendars/:id
Cannot delete the user's only calendar.
```
Response 200:
{ "message": "Calendar deleted" }

Error 400:
{ "error": "Cannot delete your only calendar" }
```

---

### Events

#### GET /api/events
List events in a date range. Expands recurring events into virtual instances.
```
Query Params:
  start         ISO8601 string    required — range start
  end           ISO8601 string    required — range end
  calendar_id   string            optional — filter by calendar

Response 200:
{
  "events": [
    {
      "id": string,
      "user_id": string,
      "calendar_id": string,
      "title": string,
      "description": string | null,
      "location": string | null,
      "start_time": ISO8601,
      "end_time": ISO8601,
      "all_day": boolean,
      "recurrence_rule": string | null,
      "google_event_id": string | null,
      "calendar_color": string,
      "calendar_name": string,
      "created_at": timestamp,
      "updated_at": timestamp,
      "linked_tasks": [
        { "id": string, "title": string, "status": string, "priority": string }
      ]
    }
  ]
}
```

#### POST /api/events
```
Request:
{
  "title": string,              // required
  "description": string,        // optional
  "location": string,           // optional
  "start_time": ISO8601,        // required
  "end_time": ISO8601,          // required
  "all_day": boolean,           // optional, default: false
  "recurrence_rule": string,    // optional, iCalendar RRULE format
  "calendar_id": string,        // optional, uses default calendar
  "task_ids": [string]          // optional, link tasks to event
}

Response 201:
{ "event": { ...eventFields, "linked_tasks": [...] } }
```

#### GET /api/events/:id
```
Response 200:
{ "event": { ...eventFields, "linked_tasks": [...] } }
```

#### PUT /api/events/:id
All fields optional.
```
Request:
{
  "title": string,
  "description": string | null,
  "location": string | null,
  "start_time": ISO8601,
  "end_time": ISO8601,
  "all_day": boolean,
  "recurrence_rule": string | null,
  "calendar_id": string,
  "task_ids": [string]
}

Response 200:
{ "event": { ...eventFields, "linked_tasks": [...] } }
```

#### DELETE /api/events/:id
```
Response 200:
{ "message": "Event deleted" }
```

---

### Google Calendar Integration

#### GET /api/google/auth
Returns a PKCE-protected Google OAuth URL with opaque, one-time state.
```
Web response 200:
{ "url": string }

Mobile request headers:
X-Optimus-Client: mobile
Authorization: Bearer <session-token>

Mobile response 200:
{
  "url": string,
  "expiresAt": timestamp
}
```
Password changes are rate limited and transactionally revoke every session
except the exact authenticated session making the request. The current opaque
credential remains valid, so the response shape is unchanged.

#### GET /api/google/callback
Google redirects to this server handler. The mobile app does not call it directly.

- Web success redirects to `/calendar?google=connected&sync=queued`.
- Mobile success redirects to the fixed, server-configured HTTPS App/Universal Link:
  `/mobile/oauth/google?status=connected`.
- Mobile failure uses `status=error` and one fixed reason: `access_denied`,
  `connection_failed`, `invalid_state`, or `oauth_error`.

Mobile redirects never contain a session token, Google token, user ID,
authorization code, state, or arbitrary client return URL. On resume, the app
must verify completion through authenticated `GET /api/google/status`.

The HTTPS origin also serves the native association documents:

- `GET /.well-known/apple-app-site-association`, built at runtime from
  `MOBILE_APPLE_TEAM_ID` and `MOBILE_IOS_BUNDLE_ID`
- `GET /.well-known/assetlinks.json`, built at runtime from
  `MOBILE_ANDROID_PACKAGE_NAME` and
  `MOBILE_ANDROID_SHA256_FINGERPRINTS`

Both are limited to `/mobile/oauth/google*`, fail with a non-cacheable `503`
when their exact production identifiers are missing or invalid, and never use
placeholder identities. `MOBILE_GOOGLE_OAUTH_RETURN_URL` must have the same
HTTPS origin as `NEXT_PUBLIC_SITE_URL`.

#### GET /api/google/status
```
Response 200 (connected):
{ "connected": true, "email": string, "connectedAt": ISO8601 }

Response 200 (not connected):
{ "connected": false, "email": null, "connectedAt": null }
```

#### POST /api/google/disconnect
Removes Google connection and deletes all imported Google calendars/events.
```
Response 200:
{ "message": "Google account disconnected" }
```

#### POST /api/google/sync
Manually trigger a full sync with Google Calendar.
```
Response 200:
{
  "message": "Sync complete",
  "calendarsImported": number,
  "eventsSynced": number
}
```

---

### Notes

#### GET /api/notes
```
Query Params:
  notebook_id   string    Filter by notebook
  is_journal    "true"    Filter to journal entries only
  is_pinned     "true"    Filter pinned notes only
  search        string    Search title & content (ILIKE)
  sort          string    "updated_at"|"created_at"|"title" (default: "updated_at")
  order         string    "asc"|"desc" (default: "desc")

Response 200:
{
  "notes": [
    {
      "id": string,
      "user_id": string,
      "notebook_id": string | null,
      "title": string,
      "content": string,
      "is_journal": boolean,
      "journal_date": string | null,
      "template_name": string | null,
      "is_pinned": boolean,
      "created_at": timestamp,
      "updated_at": timestamp,
      "notebook_name": string | null,
      "tags": [{ "id": string, "name": string, "color": string }]
    }
  ]
}
```

#### POST /api/notes
```
Request:
{
  "title": string,              // required
  "content": string,            // optional
  "notebookId": string,         // optional
  "isJournal": boolean,         // optional
  "journalDate": string,        // optional
  "templateName": string,       // optional
  "tags": [string]              // optional, array of tag IDs
}

Response 201:
{ "note": { ...noteFields } }
```

#### GET /api/notes/:id
```
Response 200:
{
  "note": {
    ...noteFields,
    "notebook_name": string | null,
    "tags": [{ "id", "name", "color" }]
  }
}
```

#### PUT /api/notes/:id
```
Request:
{
  "title": string,          // optional
  "content": string,        // optional
  "notebookId": string,     // optional
  "isPinned": boolean,      // optional
  "tags": [string]          // optional, replaces all tags
}

Response 200:
{ "note": { ...noteFields, "notebook_name", "tags": [...] } }
```

#### DELETE /api/notes/:id
```
Response 200:
{ "message": "Note deleted" }
```

---

### Notebooks

#### GET /api/notebooks
```
Response 200:
{
  "notebooks": [
    {
      "id": string,
      "user_id": string,
      "name": string,
      "parent_id": string | null,
      "position": number,
      "created_at": timestamp,
      "updated_at": timestamp,
      "note_count": number
    }
  ]
}
```

#### POST /api/notebooks
```
Request:
{
  "name": string,           // required
  "parentId": string        // optional
}

Response 201:
{ "notebook": { ...notebookFields, "note_count": number } }
```

#### PUT /api/notebooks/:id
```
Request:
{ "name": string }

Response 200:
{ "notebook": { ...notebookFields } }
```

#### DELETE /api/notebooks/:id
Orphans contained notes (sets their notebook_id to NULL).
```
Response 200:
{ "message": "Notebook deleted" }
```

---

### Resources

#### GET /api/resources
```
Query Params:
  type      string    Filter by type: "pdf"|"doc"|"image"|"link"|"other"
  search    string    Search title & notes (ILIKE)

Response 200:
{
  "resources": [
    {
      "id": string,
      "user_id": string,
      "title": string,
      "type": "pdf" | "doc" | "image" | "link" | "other",
      "file_url": string | null,
      "notes": string | null,
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### POST /api/resources
```
Request:
{
  "title": string,      // required
  "type": string,       // required: "pdf"|"doc"|"image"|"link"|"other"
  "fileUrl": string,    // optional
  "notes": string       // optional
}

Response 201:
{ "resource": { ...resourceFields } }
```

#### GET /api/resources/:id
```
Response 200:
{ "resource": { ...resourceFields } }
```

#### PUT /api/resources/:id
```
Request:
{
  "title": string,      // optional
  "type": string,       // optional
  "fileUrl": string,    // optional
  "notes": string       // optional
}

Response 200:
{ "resource": { ...resourceFields } }
```

#### DELETE /api/resources/:id
```
Response 200:
{ "message": "Resource deleted" }
```

---

### Flashcard Decks

#### GET /api/flashcard-decks
```
Response 200:
{
  "decks": [
    {
      "id": string,
      "user_id": string,
      "name": string,
      "description": string | null,
      "created_at": timestamp,
      "updated_at": timestamp,
      "card_count": number,
      "due_count": number
    }
  ]
}
```

#### POST /api/flashcard-decks
```
Request:
{
  "name": string,               // required
  "description": string         // optional
}

Response 201:
{ "deck": { ...deckFields } }
```

#### GET /api/flashcard-decks/:id
Returns deck with all its cards.
```
Response 200:
{
  "deck": { "id", "user_id", "name", "description", "created_at", "updated_at" },
  "cards": [
    {
      "id": string,
      "deck_id": string,
      "front": string,
      "back": string,
      "ease_factor": number,        // SM-2 ease factor (default 2.5)
      "interval_days": number,      // days until next review
      "next_review_at": timestamp,
      "review_count": number,
      "last_reviewed_at": timestamp | null,
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### PUT /api/flashcard-decks/:id
```
Request:
{
  "name": string,           // optional
  "description": string     // optional
}

Response 200:
{ "deck": { ...deckFields } }
```

#### DELETE /api/flashcard-decks/:id
```
Response 200:
{ "message": "Deck deleted" }
```

---

### Flashcards

#### GET /api/flashcard-decks/:id/cards
```
Response 200:
{ "cards": [{ ...cardFields }] }
```

#### POST /api/flashcard-decks/:id/cards
```
Request:
{
  "front": string,      // required
  "back": string        // required
}

Response 201:
{
  "card": {
    ...cardFields,
    "ease_factor": 2.50,
    "interval_days": 0,
    "review_count": 0,
    "last_reviewed_at": null
  }
}
```

#### PUT /api/flashcard-decks/:id/cards/:cardId
```
Request:
{
  "front": string,      // optional
  "back": string        // optional
}

Response 200:
{ "card": { ...cardFields } }
```

#### DELETE /api/flashcard-decks/:id/cards/:cardId
```
Response 200:
{ "message": "Card deleted" }
```

#### POST /api/flashcard-decks/:id/review
Submit a review using the SM-2 spaced repetition algorithm.
```
Request:
{
  "cardId": string,     // required
  "grade": number       // required: 0 (again), 2 (hard), 3 (good), 5 (easy)
}

Response 200:
{ "card": { ...updatedCardFields } }
```
Grade 0-2: incorrect — resets interval to 1 day, review_count to 0.
Grade 3-5: correct — increases interval and adjusts ease_factor per SM-2.

---

### Reading List

#### GET /api/reading-list
```
Query Params:
  status    string    Filter by: "unread"|"reading"|"completed"

Response 200:
{
  "items": [
    {
      "id": string,
      "user_id": string,
      "title": string,
      "url": string | null,
      "resource_id": string | null,
      "status": "unread" | "reading" | "completed",
      "progress": number,          // 0-100
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### POST /api/reading-list
```
Request:
{
  "title": string,          // required
  "url": string,            // optional
  "resourceId": string      // optional, link to a resource
}

Response 201:
{ "item": { ...itemFields, "status": "unread", "progress": 0 } }
```

#### PUT /api/reading-list/:id
```
Request:
{
  "title": string,          // optional
  "url": string,            // optional
  "status": string,         // optional
  "progress": number,       // optional, 0-100
  "resourceId": string      // optional
}

Response 200:
{ "item": { ...itemFields } }
```

#### DELETE /api/reading-list/:id
```
Response 200:
{ "message": "Item deleted" }
```

---

### Checklist (Routines)

#### GET /api/checklist/sections
Returns all sections with their items and today's completion logs.
```
Response 200:
{
  "sections": [
    {
      "id": number,
      "user_id": number,
      "name": string,
      "color": string,
      "position": number,
      "created_at": timestamp,
      "updated_at": timestamp,
      "items": [
        { "id": number, "name": string, "position": number }
      ]
    }
  ],
  "todayLogs": {
    "<item_id>": boolean        // map of item ID to completion status
  }
}
```

#### POST /api/checklist/sections
```
Request:
{
  "name": string,       // required
  "color": string       // optional, default: "#6366f1"
}

Response 201:
{ "section": { ...sectionFields, "items": [] } }
```

#### PUT /api/checklist/sections/:id
```
Request:
{
  "name": string,       // optional
  "color": string,      // optional
  "position": number    // optional
}

Response 200:
{ "section": { ...sectionFields } }
```

#### DELETE /api/checklist/sections/:id
```
Response 200:
{ "success": true }
```

#### POST /api/checklist/sections/:id/items
```
Request:
{ "name": string }

Response 201:
{
  "item": {
    "id": number,
    "section_id": number,
    "name": string,
    "position": number,
    "created_at": timestamp,
    "updated_at": timestamp
  }
}
```

#### PUT /api/checklist/items/:id
```
Request:
{
  "name": string,       // optional
  "position": number    // optional
}

Response 200:
{ "item": { ...itemFields } }
```

#### DELETE /api/checklist/items/:id
```
Response 200:
{ "success": true }
```

#### POST /api/checklist/log
Toggle completion for a checklist item.
```
Request:
{
  "item_id": number,        // required
  "completed": boolean,     // optional, default: true
  "date": date              // optional, default: today
}

Response 200:
{
  "log": {
    "id": number,
    "item_id": number,
    "log_date": date,
    "completed": boolean,
    "created_at": timestamp,
    "updated_at": timestamp
  }
}
```

#### GET /api/checklist/history
```
Query Params:
  start    date    required — range start
  end      date    required — range end

Response 200:
{
  "logs": [
    { "item_id": number, "log_date": date, "completed": boolean }
  ]
}
```

---

### Day Plan

#### GET /api/day-plan/blocks
```
Response 200:
{
  "blocks": [
    {
      "id": number,
      "user_id": number,
      "title": string,
      "start_time": string,     // "HH:MM:SS" format
      "end_time": string,       // "HH:MM:SS" format
      "color": string,
      "position": number,
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### POST /api/day-plan/blocks
```
Request:
{
  "title": string,          // required
  "start_time": string,     // required, "HH:MM:SS"
  "end_time": string,       // required, "HH:MM:SS"
  "color": string           // optional, default: "#14b8a6"
}

Response 201:
{ "block": { ...blockFields } }
```

#### PUT /api/day-plan/blocks/:id
```
Request:
{
  "title": string,          // optional
  "start_time": string,     // optional
  "end_time": string,       // optional
  "color": string,          // optional
  "position": number        // optional
}

Response 200:
{ "block": { ...blockFields } }
```

#### DELETE /api/day-plan/blocks/:id
```
Response 200:
{ "success": true }
```

#### POST /api/day-plan/blocks/reorder
```
Request:
{ "orderedIds": [number] }      // block IDs in desired order

Response 200:
{ "success": true }
```

#### GET /api/day-plan/status?date={YYYY-MM-DD}
```
Response 200:
{ "status": "accepted" | "edited" | "rejected" | null }
```

#### POST /api/day-plan/apply
Apply day plan blocks as calendar events for a specific date.
```
Request:
{
  "date": date,                 // required, "YYYY-MM-DD"
  "status": string,             // required: "accepted"|"edited"|"rejected"
  "blocks": [                   // optional, blocks to create as events
    { "title": string, "start_time": string, "end_time": string }
  ]
}

Response 200:
{
  "success": true,
  "events": [{ ...createdEventFields }]
}
```

---

### Dashboard

#### GET /api/dashboard/stats
Weekly statistics for the dashboard.
```
Response 200:
{
  "stats": {
    "tasksCompletedThisWeek": number,
    "tasksCompletedLastWeek": number,
    "habitRateThisWeek": number,        // 0-100 percentage
    "habitRateLastWeek": number,        // 0-100 percentage
    "notesThisWeek": number,
    "notesLastWeek": number
  }
}
```

#### GET /api/dashboard/indicators
Quick indicator counts for the dashboard.
```
Response 200:
{
  "indicators": {
    "overdueTaskCount": number,
    "habitsDoneToday": number,
    "habitsTotal": number
  }
}
```

---

### Tags

#### GET /api/tags
```
Response 200:
{
  "tags": [
    {
      "id": number,
      "user_id": number,
      "name": string,
      "color": string,
      "created_at": timestamp,
      "updated_at": timestamp
    }
  ]
}
```

#### POST /api/tags
Creates a tag or updates the color if a tag with the same name exists (upsert).
```
Request:
{
  "name": string,       // required
  "color": string       // optional, default: "#6366f1"
}

Response 201:
{ "tag": { ...tagFields } }
```
