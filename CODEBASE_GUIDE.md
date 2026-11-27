# Optimus Codebase Guide

This document explains the current Optimus working tree as of **2026-08-13**. It is intended to answer four questions:

1. What is this application?
2. Where does each kind of code live?
3. How does a user action travel through the system?
4. Why do both `database.sql` and many migration files exist?

The guide describes the code that is actually wired today, and separately labels historical or dormant schema. Start with [Architecture in one page](#architecture-in-one-page), then use the feature and API sections as a reference.

## 1. Executive summary

Optimus is a **single-repository, full-stack productivity application**. It is a private, invite-only workspace: the only public screens are sign-in, invitation acceptance, password reset and the account-deletion policy. The authenticated workspace covers for tasks, projects, notes, calendars, whiteboards, saved links, study resources, routines, collaboration, notifications, and Google Calendar integration.

The important architectural facts are:

- It uses the **Next.js App Router**. Pages and HTTP API handlers live in the same `src/app` tree.
- Most authenticated screens are **client React components**, but authentication is checked first in a **server layout**.
- Client code calls a central wrapper in `src/services/api.js`; there is no separately deployed backend.
- API handlers use **raw, parameterized PostgreSQL queries** through `pg`; there is no ORM and no generated model layer.
- Web and mobile use the same database-backed session system. Web receives an `HttpOnly` cookie; mobile receives the opaque token and sends it as a bearer token.
- Personal data is owner-scoped. Project data is visible to project members, but edit/delete rules distinguish the item creator from the project creator.
- Calendar recurrence is expanded on read from master events. Task recurrence creates the next concrete task when the current task becomes done.
- Google synchronization is synchronous/direct. There is no current background worker or integration queue.
- Notifications are currently limited to project invitations and invitation acceptances. Broader activity remains in project history.
- `database.sql` is a fresh-database baseline. Ordered files in `migrations/` evolve both old and fresh databases to the final schema.

At the time of this review the repository contains roughly:

- 288 JavaScript/CSS source files and 47,450 source lines
- 73 `/api` route files plus 2 `/.well-known` route files
- 90 feature/UI component files
- 23 hooks and 56 library modules
- 22 active SQL migration files
- 10 Node test files and 1 Playwright specification file

## 2. Architecture in one page

```mermaid
flowchart LR
    U[Web browser or mobile app]
    P[Next.js pages and layouts]
    C[React feature components]
    H[Feature hooks]
    A[src/services/api.js]
    R[Next.js route handlers]
    S[Domain and security libraries]
    D[(PostgreSQL)]
    G[Google APIs]
    E[Resend email API]

    U --> P
    P --> C
    C --> H
    H --> A
    A -->|/api/* JSON| R
    R --> S
    R --> D
    S --> D
    S --> G
    R --> E
```

The normal request path is:

```text
page -> component -> feature hook -> service method -> /api route
     -> withAuth -> validation/access check -> SQL transaction/query
     -> JSON response -> hook state -> React re-render
```

A representative task update is:

```mermaid
sequenceDiagram
    participant UI as TaskModal/Kanban
    participant Hook as useTaskMutations
    participant API as services/api.js
    participant Route as /api/tasks/[id]
    participant Access as projectAccess/tagAccess
    participant DB as PostgreSQL

    UI->>Hook: updateTask(id, changes)
    Hook->>API: taskService.update(...)
    API->>Route: PUT JSON + cookie/bearer token
    Route->>Route: withAuth resolves session
    Route->>Access: validate visibility and edit rights
    Route->>DB: BEGIN; lock task; update joins/status
    alt first transition to done and recurring
        Route->>DB: insert next occurrence idempotently
    end
    Route->>DB: COMMIT
    Route-->>API: updated task JSON
    Route->>DB: after the response, record project activity when applicable
    API->>API: emit data-changed event
    API-->>Hook: updated task
    Hook-->>UI: query cache refreshes tasks, then dependent views, in the background
```

## 3. Technology stack

| Layer | Choice | Where it is visible |
|---|---|---|
| Framework | Next.js 16 App Router | `src/app`, `next.config.mjs` |
| UI | React 19 | client pages, components, contexts, hooks |
| Language | JavaScript ES modules | `package.json` has `"type": "module"`; there is a `jsconfig.json`, not a TypeScript app |
| Styling | Tailwind CSS 4, global utility/design classes, a few CSS modules | `src/app/globals.css`, `home.module.css`, auth/account CSS modules |
| Database | PostgreSQL via `pg` | `src/lib/db.js`, `database.sql`, `migrations/` |
| Authentication | bcrypt passwords + random opaque session tokens | `src/lib/auth.js`, `sessionTokens.js` |
| Rich notes | Tiptap | `src/components/notes/NoteEditor.js` |
| Whiteboards | Excalidraw | `src/components/whiteboards/WhiteboardCanvas.js` |
| Drag/drop | dnd-kit | task list and Kanban components |
| Calendar integration | Google OAuth and Calendar APIs | `src/lib/google*.js`, Google API routes |
| Email | Resend HTTP API | `src/lib/email.js` |
| Analytics | Vercel Analytics (only when hosted on Vercel) | root app layout |
| Testing | Node's test runner + Playwright | `tests/`, `e2e/` |
| CI | GitHub Actions + PostgreSQL 17 | `.github/workflows/ci.yml` |

There is no ORM, GraphQL layer, Redux store, message broker, cron service, file-storage SDK, or separate worker process in the current application.

## 4. Repository map

```text
optimus/
|-- src/
|   |-- app/                 Next.js pages, layouts, API routes, SEO routes
|   |-- components/          React UI grouped by feature
|   |-- hooks/               Client-side fetching and mutation state
|   |-- context/             Authentication and theme providers
|   |-- services/api.js      The browser's single JSON API client
|   |-- lib/                 Server/domain/security utilities and some shared UI logic
|   |-- proxy.js             Page redirect guard and request-ID propagation
|   `-- instrumentation.js   Structured logging for unhandled request errors
|-- public/avatars/          Built-in profile avatar SVGs
|-- database.sql             Fresh database baseline
|-- migrations/              Ordered, checksum-protected schema history
|-- scripts/                 Migration, verification, token, deployment, and E2E tools
|-- tests/                   Node tests and database integration test
|-- e2e/                     Browser critical-path tests
|-- .github/workflows/       CI definition
|-- package.json             Dependencies and developer commands
|-- next.config.mjs          Security headers and Next configuration
|-- .env.example             Configuration contract
|-- README.md                Setup/release operations summary
|-- PRODUCT_DESCRIPTION.md   Product-facing description
|-- FEATURES.md              Feature inventory
`-- appPlan.md               Earlier planning/design material; not the runtime source of truth
```

### Top-level documentation roles

- `README.md` is the concise setup, production, mobile auth, account deletion, notifications, and Google OAuth operations guide.
- `PRODUCT_DESCRIPTION.md` explains the product in customer/product language.
- `FEATURES.md` is a feature catalog.
- `appPlan.md` is planning context and can contain ideas that are broader than the current code.
- This file, `CODEBASE_GUIDE.md`, is the engineering map. When documents disagree, the current routes, libraries, and migrations are authoritative.

## 5. Next.js application structure

### Route groups and layouts

Parentheses in `src/app/(auth)` and `src/app/(dashboard)` are **route groups**. They organize files and attach layouts but do not appear in the URL.

- `src/app/layout.js` is the root server layout. It installs global CSS, the toast provider, Vercel Analytics, metadata, and an inline pre-hydration theme script.
- `src/app/(auth)/layout.js` checks the session on the server. An already signed-in user is redirected to `/dashboard`.
- `src/app/(dashboard)/layout.js` checks the session on the server. An unauthenticated user is redirected to `/` (sign in), while an authenticated user is injected into `AuthProvider` and rendered in `DashboardShell`.
- `src/app/(auth)/layout.js` wraps every signed-out screen in `AuthFrame` and forwards a signed-in user to `/dashboard`.
- `src/proxy.js` is a lightweight early page guard. It redirects protected page paths when no cookie exists and attaches an `x-request-id`. It only checks cookie presence; the server layout/API authentication performs the real database-backed validation. API paths are excluded from this proxy.

### User-facing pages

| URL | File | Purpose |
|---|---|---|
| `/` | `src/app/(auth)/page.js` | sign in (the only entry point) |
| `/invite` | `src/app/(auth)/invite/page.js` | accept a workspace invitation and create an account |
| `/forgot-password` | `src/app/(auth)/forgot-password/page.js` | request reset mail |
| `/reset-password` | `src/app/(auth)/reset-password/page.js` | consume reset token |
| `/account-deletion` | `src/app/account-deletion/page.js` | public policy plus authenticated deletion flow |
| `/mobile/oauth/google` | `src/app/mobile/oauth/google/page.js` | fixed mobile OAuth result/App Link destination |
| `/dashboard` | `src/app/(dashboard)/dashboard/page.js` | aggregated daily command center |
| `/tasks` | `src/app/(dashboard)/tasks/page.js` | task list, Kanban, filters, bulk actions |
| `/sprints` | `src/app/(dashboard)/sprints/page.js` | personal sprints: current board, planning, history |
| `/notes` | `src/app/(dashboard)/notes/page.js` | notebooks, rich notes, journals |
| `/calendar` | `src/app/(dashboard)/calendar/page.js` | month/week/day calendar, time blocking, Google sync |
| `/projects` | `src/app/(dashboard)/projects/page.js` | project cards and detailed collaboration view |
| `/whiteboards` | `src/app/(dashboard)/whiteboards/page.js` | Excalidraw boards and templates |
| `/library` | `src/app/(dashboard)/library/page.js` | Links, Resources, Reading list and Flashcards tabs |
| `/routines` | `src/app/(dashboard)/routines/page.js` | Routines: daily checklist + day planner |
| `/settings` | `src/app/(dashboard)/settings/page.js` | profile, appearance, sessions, notifications, Google/account controls |

`/login`, `/signup`, `/contact`, `/habits`, `/bookmarks` and `/resources` are permanent redirects declared in `next.config.mjs`. `robots.js` allows only `/` and `/account-deletion`, and the root layout marks every page `noindex`. `sitemap.js` exposes only public pages. The two `.well-known` route handlers generate iOS and Android app-association JSON at runtime.

### Dashboard shell

`src/components/layout/DashboardShell.js` owns the persistent workspace frame: the sidebar sits on the canvas and every page renders inside a single scrolling sheet (`.app-sheet`).

- responsive/collapsible sidebar (collapse applies only at desktop widths; phones use a drawer and top bar)
- quick-capture modal, opened from the sidebar "New" item, the mobile top bar, or the keyboard
- global command palette
- keyboard shortcuts: `Ctrl/Cmd+K` for search and `Ctrl/Cmd+Shift+K` for quick capture
- localStorage persistence for sidebar state

`Sidebar.js` hosts navigation (Today › Routines, Tasks, Calendar, Projects, Notes › Whiteboards, Library), search, quick capture, the Founder Lobby entry, notifications and the account menu. `PageHeader.js` renders the serif page title, an optional description and quiet figures. Pages use the `.page` (scrolling document) or `.page-fill` (full-height work surface) wrappers from `globals.css`.

## 6. Frontend organization and state flow

### Components

Components are grouped by domain rather than by technical layer:

- `components/tasks`: cards, filters, modal, list, Kanban
- `components/calendar`: header/sidebar, month/week/day grids, event modal/block/pill, calendar manager, time-block panel
- `components/notes`: notebook sidebar, note list/editor, journal, templates
- `components/projects`: card, detail panel, modal
- `components/whiteboards`: card, modal, canvas, templates
- `components/library`: the Library's Links view and study library (resources, reading list, flashcards)
- `components/bookmarks`: link row, collection list, modal (used by the Library's Links tab)
- `components/resources`: resource, reading-list, deck/card study interfaces (used by the Library)
- `components/checklist` and `components/day-plan`: the Routines feature
- `components/dashboard`: Today's section headings, routine checklist and morning review
- `components/auth`: the sign-in frame, login and invitation forms, password input
- `components/settings`: the invitations panel
- `components/ui`: shared primitives (Button, Input, Select, Modal/sheet, Tabs, Badge, Toast, …) styled by the tokens in `globals.css`; see `docs/design-system.md`
- `components/notifications`: center, history, invitation actions, alerts, preferences, display mapping
- `components/search` and `components/quick-capture`: cross-feature entry points
- `components/ui`: reusable controls such as button, modal, input, tabs, toast, loading/error/empty states, and load-more control

### Contexts

- `AuthContext.js` holds the current user and browser login/invitation-signup/logout behavior. `login()` honours a same-origin `?redirect=` path. The server layouts normally provide `initialUser`, so client code does not need an initial `/auth/me` round-trip.
- `ThemeContext.js` stores an appearance of System, Light or Dark (in local storage and the user profile), resolves it to `data-theme="light" | "dark"` on `<html>`, and follows the operating system while System is selected. Legacy colour-theme values fall back to System. Only the workspace layout mounts `ThemeProvider`; the signed-out screens are always light.
- `QueryContext.js` provides the TanStack Query cache for the workspace. There is one browser cache per signed-in member: it outlives route changes, and a different member signing in on the same browser starts from an empty cache. There is no other global domain-state store; feature hooks read through the cache and pages own their UI state.

### Navigation and preserved pages

`next.config.mjs` enables `cacheComponents` (with `partialPrefetching`). Next.js keeps recently visited routes mounted but hidden in React's `<Activity>` instead of unmounting them, so returning to a page restores its state, scroll position and editors at once. Effects still clean up while a page is hidden and run again when it shows. Popovers close as their page is hidden (`useCloseWhenHidden`); dialogs and drafts deliberately stay as the member left them.

Segments that read the session cookie or search params before rendering (the workspace and sign-in layouts, the Founder Lobby, the mobile OAuth result) export `instant = false`. Request-time route handlers call `connection()` instead of the old `dynamic = "force-dynamic"`, which Cache Components does not accept.

### API client and cache behavior

`src/services/api.js` is the only general browser API wrapper.

- It prefixes endpoints with `/api`.
- It sends JSON with `credentials: "include"`.
- Non-2xx JSON becomes an `Error` carrying `status` and response data.
- A non-auth API `401` emits `optimus-session-expired`; `AuthContext` clears local user state and redirects to login.
- It keeps no response cache of its own; the TanStack Query cache does that.
- Every successful non-GET request emits `optimus-data-changed` with its endpoint. `QueryContext` maps the endpoint to the cached data it can change (`lib/queryInvalidation.js`): the written resource refreshes at once, and dependent views (project counts, Today, sidebar badges) refresh once a burst of writes settles. That is why a quick-captured task appears on Today without a reload. A confirmed assistant action (`/assistant/actions/[id]`) can change anything, so it refreshes the whole cache.
- Autosaves pass `refreshVisible: false` (note and whiteboard updates, marking notifications read). They only mark data stale, so typing never refetches the list on screen.

### Fetching hooks

Domain hooks (`useTasks`, `useNotes`, `useProjects`, `useCalendars`, `useEvents`, `useChecklist`, and others) are TanStack Query hooks that keep their previous return shapes. Query keys start with the API resource they read, e.g. `["tasks", "list", filters]`.

- Cached data shows immediately. Anything older than 30 seconds refreshes in the background when a page shows it or the window regains focus. Background refreshes never return a list to its loading skeleton.
- `useCursorResource` wraps `useInfiniteQuery` for keyset-paginated lists. Its `setItems` applies optimistic edits and drops a refresh already in flight so it can't overwrite them; its `refetch` joins a refresh that is already running.
- Failed reads retry once, except 4xx responses.
- `useCleanFilters` stabilizes query filters so hooks do not refetch because of object identity changes.
- Mutation helpers (`useTaskMutations` and the like) call the services directly; the data-changed event refreshes the cache.
- Notifications have dedicated summary/history/alert/sound hooks because their visibility, read-state, and polling rules differ from ordinary list resources.

Most large lists use cursor pagination. Calendar reads instead require a bounded date range, and the server rejects ranges over 90 days.

## 7. Backend/API conventions

An API route normally looks like:

```js
export const POST = withAuth(async (request) => {
  // parse and validate
  // check ownership/membership
  // query or transaction
  return apiResponse({ ... });
});
```

The shared conventions are:

- `withAuth` resolves the current session, distinguishes database/auth dependency failure (`503`) from a missing/invalid session (`401`), and attaches `request.user`.
- `apiResponse`, `apiNoStoreResponse`, `apiError`, and `apiUnavailable` produce consistent JSON responses.
- `apiValidation.js` validates strings, enums, booleans, dates, integers, UUIDs, UUID arrays, and colors. This is hand-written runtime validation rather than a schema library.
- Queries use `$1`, `$2`, and so on. Dynamic SQL is limited to controlled clauses/field lists after validation.
- Multi-row changes and any write that must be atomic use `transaction()` from `db.js`.
- Domain-specific access helpers live in `projectAccess.js`, `resourceAccess.js`, `tagAccess.js`, and `notebookAccess.js`.
- The event API is more layered than other features: route -> collection/detail service -> repository/presenter/permission/status modules.
- Expected validation/access errors become 4xx JSON. Unexpected exceptions are logged and generally become a generic 500 without leaking internals.

### Database connection behavior

`src/lib/db.js` creates a `pg.Pool` using `DATABASE_URL`, with `POSTGRES_URL` as a deployment fallback. The default pool maximum is 5. `DATE` values are returned as raw `YYYY-MM-DD` strings to prevent timezone shifts during JSON serialization.

`databaseUrl.js` validates that the URL is PostgreSQL and normalizes `sslmode=require`, `prefer`, or `verify-ca` to certificate-verifying `verify-full`. There is no automatic localhost fallback when configuration is missing.

## 8. Authentication and account flows

### Web session flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant R as Auth route
    participant DB as PostgreSQL

    B->>R: POST /api/auth/login
    R->>DB: rate-limit bucket + user lookup
    R->>R: bcrypt.compare (dummy hash for unknown email)
    R->>DB: store SHA-256(token), device, IP, 7-day expiry
    R-->>B: user JSON + HttpOnly SameSite=Lax cookie
    B->>R: later request with cookie
    R->>DB: hash cookie and join active session to active user
    R-->>B: protected response
```

The raw session token is never stored in PostgreSQL. It is 48 random bytes encoded as base64url; only its SHA-256 hash is stored. Cookies are `Secure` in production and expire after seven days.

`getAuthUser`, login, signup and profile updates read the user row as JSON (`lib/userRecord.js`, `to_jsonb(u) - 'password_hash'`) and pick fields in JavaScript. A deploy that runs ahead of its migration then sees a new column as absent (no admin role, assistant off) instead of failing every signed-in request. Still run migrations before deploying.

### Mobile session flow

Mobile explicitly sends `X-Optimus-Client: mobile` to login/signup (signup needs an invitation token) and receives `{ user, token, expiresAt }`. It then sends `Authorization: Bearer <token>`. Bearer credentials take precedence over a cookie when both are present.

`POST /api/auth/refresh` is mobile-only and bearer-only. It locks the current session row and atomically replaces the token hash and expiry. The old token stops working immediately.

### Password reset and password change

- Forgot-password always avoids exposing whether an account exists. Reset tokens are hashed in `password_resets` and expire after one hour.
- `email.js` calls Resend directly. In development, missing email configuration does not expose a real delivery; in production it is an error.
- Changing a password requires the current password and exact current session. It updates the bcrypt hash and revokes every other session in the same transaction.

### Account deletion

Deletion requires the exact phrase `DELETE MY ACCOUNT` and the current password. `accountDeletion.js` then runs a single transaction:

1. Lock and reauthenticate the account.
2. Transfer each owned shared project to its longest-standing active remaining member.
3. Delete owned projects with no remaining active member.
4. Transfer the deleting user's project-linked tasks, notes, whiteboards, reading-list items, and events to the surviving project owner.
5. Move transferred events to a surviving owner's calendar and sever their old Google identity.
6. Delete sessions, OAuth flows, Google credentials, and finally the user row.

Foreign-key cascades remove the remaining private data. `project_activity.actor_user_id` becomes `NULL` so shared audit history survives without retaining the deleted profile.

### A naming trap: JWT

The current authentication path does **not** mint JWTs even though `jsonwebtoken` and `JWT_SECRET` still appear in dependency/configuration history. `JWT_SECRET` is only used by `manage-google-token-encryption.mjs` when explicitly migrating legacy Google tokens with `--allow-jwt-legacy`. New session credentials are opaque random tokens.

## 9. Authorization and collaboration model

There are no owner/editor/viewer roles on projects. An abandoned role experiment was explicitly removed.

Workspace accounts have a `users.role` of `member` or `admin`. Admins manage accounts from `/admin` (`withAdmin` in `lib/apiUtils.js`, which answers 404 to everyone else): they add members with a password, edit name, email and timezone, change roles, suspend (`is_active = false`, which deletes the member's sessions), set a new password, and turn the assistant on or off. Admin views show account details, item counts and assistant usage only, never a member's tasks, notes or conversations. `lib/members.js` locks the active admins on every update so the workspace always keeps at least one, and no admin can demote or suspend themselves.

| Situation | Visible to | Editable by | Deletable by |
|---|---|---|---|
| Personal item (`project_id IS NULL`) | item creator | item creator | item creator |
| Project-linked task/note/event/whiteboard | all project members | item creator or project creator | project creator |
| Milestone | project members | milestone creator or project creator | project creator according to route checks |
| Project itself/membership | project members can read | project creator controls project/membership | project creator |

The owner is `projects.user_id`. Membership is a row in `project_members`; a database trigger ensures each project creator is also a member.

`projectScopedAccessCondition(alias)` is the core SQL visibility rule: personal rows must belong to the viewer, while project rows require a matching membership. The route then applies the stricter edit/delete rule.

Shared event responses deliberately hide the creator's private calendar ID and Google event/sync fields from other project members. They see project-derived calendar labeling/color instead.

Tags remain user-owned. A project owner editing someone else's shared item may retain/remove tags already on that item but cannot attach unrelated private tags owned by the collaborator.

## 10. Feature-by-feature flow

### Today (dashboard)

Today (`/dashboard`) uses one aggregate endpoint, `/api/dashboard/overview`, instead of making a request per widget. The endpoint concurrently computes task/project metrics, bounded calendar events, and day-plan status. Client date boundaries and the IANA timezone are sent explicitly so “today” and weekly metrics match the browser.

The page merges today's events, day-plan blocks and due tasks into one agenda with a "now" marker, lists overdue/blocked work, and shows the routine checklist (`TodayRoutines`), project progress and the week ahead. The morning review opens only from the "Plan your day" prompt and can be dismissed for the day. Mutation events from anywhere in the open browser schedule a background overview refresh.

### Tasks

Core tables: `tasks`, `task_tags`, `task_dependencies`, `tags`.

- A subtask is another `tasks` row with `parent_task_id`.
- Statuses are `todo`, `in_progress`, `on_hold`, `done`; priorities are `low`, `medium`, `high`, `urgent`.
- The list/Kanban views share the same routes and dnd-kit reordering.
- Bulk complete, delete, status update, archive, and reorder are handled by `/api/tasks/bulk`.
- Dependencies must be visible to the viewer and, for a project task, in the same project.
- Completing a recurring task is transition-based: only the first change from non-done to done creates the next task. A row lock plus the unique `recurrence_source_task_id` index makes retries/concurrent completion idempotent.
- A task is scheduled when a calendar event the viewer can see is linked to it through `event_tasks` and is still ahead: a one-off event that hasn't ended and isn't done or cancelled, or a repeating event. `lib/taskBlocks.js` holds that SQL. `/api/tasks` returns each task's `next_block` and filters with `scheduled=yes|no`, and `/api/tasks/[id]` returns up to five upcoming `blocks`.
- Scheduling from the tasks page (`TaskScheduler`, as a dialog from a row or inline in the task panel) and from the calendar's planning panel creates the same focus event through `lib/timeBlocking.js`. Its default length is the task's estimate, rounded up to a listed length, at most four hours.
- Events made in Google Calendar have no task attached. Each Google import links an upcoming, unlinked Google event to the one open task its title names (`Write deck` or `Focus: Write deck`, any case), through `linkImportedEventsToTasks` in `lib/taskBlocks.js`, so it shows as that task's block.

### Sprints

Core tables: `sprints`, `sprint_tasks`. Logic lives in `lib/sprints.js`; pure date and velocity helpers in `lib/sprintDates.js`.

- A sprint belongs to one member and spans their personal and project work. Other members get a 404 for it, and `/api/tasks` only filters and labels by the viewer's own rows.
- Membership is a `sprint_tasks` row, never a column on `tasks`, so planning a shared task changes neither the task nor the project activity feed. Two members can hold the same task in their own sprints.
- Only open, top-level, unarchived tasks the member can edit can join. A partial unique index keeps a task in one of that member's open sprints; adding it elsewhere moves it.
- `/api/tasks?sprint_id=<id>` lists a sprint's tasks, and `sprint_id=none` lists the backlog.
- A partial unique index allows one active sprint per member. Sprints never close themselves.
- Closing sets each row's `outcome` (`completed` or `unfinished`) in a transaction and adds a new row for unfinished tasks moving to a planned sprint, so the closed sprint keeps its record. Counts on a closed sprint read `outcome`, so later status changes don't rewrite history.
- `tasks.completed_at` is maintained by a database trigger on every status change. Completion metrics read it rather than `updated_at`, which any later edit moves.

### Projects and collaboration

Core tables: `projects`, `project_members`, `project_invitations`, `milestones`, `project_activity`, `notifications`.

- Project creation automatically creates owner membership through a database trigger.
- Adding a member by email creates or renews a pending invitation; it does not immediately grant membership.
- Accepting an invitation transactionally changes invitation status and inserts membership.
- Tasks, notes, events, whiteboards, and reading-list items become shared by assigning `project_id`.
- Activity is a persistent project-local audit feed. It is not the same thing as the notification center. Entries are written with `recordProjectActivityAfterResponse`, after the change has committed and the response has gone out (Next.js `after()`), so saves never wait on them. A failed activity write is logged and the change still stands.
- Milestones carry `created_by` because collaboration requires creator-aware editing.

### Notes and journals

Core tables: `notebooks`, `notes`, `note_tags`, `tags`.

Tiptap stores note content as text containing editor HTML. The notes page owns selection, search, title save, content autosave, journal/template creation, and project/notebook assignment. Saves are serialized; pending title/content changes are flushed before switching/deleting and on page hide. This prevents a slower earlier save from overwriting a newer edit.

A journal is a normal note with `is_journal` and `journal_date`. A project-linked note follows the collaboration permission model; a notebook remains personal.

### Calendar and events

Core tables: `calendars`, `events`, `event_tasks`, `event_occurrence_statuses`.

- Events can be ordinary events, focus blocks, or time blocks.
- Event status can be scheduled, in progress, done, missed, or cancelled.
- Events can link to multiple accessible tasks through `event_tasks`.
- Calendar list reads are range-bounded to 90 days.
- Missed display status is derived on read; ordinary reads do not persist derived missed state.
- Recurring master rows are expanded in `recurrence.js` into virtual IDs such as `master-uuid___2026-08-13`.
- Per-occurrence status is stored separately, so marking one recurring occurrence done does not modify the whole series.
- App recurrence rules are converted to/from the supported subset of Google RRULEs.

### Google Calendar

Core tables: `google_connections`, `google_oauth_flows`, plus Google fields on `calendars` and `events`.

OAuth uses state + PKCE:

1. `/api/google/auth` creates a random opaque state, stores only its SHA-256 hash, encrypts the PKCE verifier, binds the flow to the current session, and expires it after 10 minutes.
2. Google redirects to `/api/google/callback`.
3. The callback atomically consumes the one-time flow before exchanging the code.
4. Access and refresh tokens are encrypted with AES-256-GCM under `TOKEN_ENCRYPTION_KEY`.
5. The server immediately imports calendars, pushes eligible pending local events, and imports Google events.

Web callbacks also require the signed-in cookie and return to `/calendar`. Mobile flows are identified by their opaque state prefix, do not require a callback cookie, and redirect only to the fixed configured HTTPS `/mobile/oauth/google` App/Universal Link. No token, user ID, code, or client-provided return URL is placed in the redirect.

Calendar page load performs one sync when connected; the user can also press Sync. Event create/update commits locally and then directly attempts the Google upsert, returning a sync outcome. Event deletion tries Google first and does not delete locally when that remote deletion fails. Read-only Google calendars are imported but excluded from local push operations.

The final migrations removed the earlier integration queue; there is no cron/worker to retry Google operations in the background.

### Whiteboards

Core table: `whiteboards`.

Excalidraw is dynamically imported in the browser. Board JSON is limited to about 2 MB. Saves carry `content_version`; the server locks the row and returns `409` if another tab saved a newer version. The browser serializes saves and keeps the latest draft in IndexedDB (`optimus-local-drafts`) until the server accepts it. This combines optimistic concurrency with local crash/reload recovery.

### Bookmarks

Core tables: `bookmark_collections`, `bookmarks`, `bookmark_tags`.

Bookmarks and nested collections are personal. On create/update the server can fetch page title/Open Graph metadata, but `safeRemoteMetadata.js` defends that server-side request against SSRF: only HTTP(S), standard ports, public DNS/IP addresses, limited redirects, HTML, identity encoding, a 5-second timeout, and a 512 KB response are accepted.

### Resources, reading list, and flashcards

Core tables: `resources`, `reading_list`, `flashcard_decks`, `flashcards`.

- Resources store metadata and a `file_url`; this repository does not implement binary upload/storage.
- Reading-list items can link to a resource and optionally a project.
- Flashcards are grouped by owner-scoped deck and use ease factor, interval, next review, last review, and review count fields for spaced-repetition updates.

### Routines: checklist and day plan

The `/routines` page (formerly `/habits`) combines two systems, and Today shows the checklist inline:

- `checklist_sections`, `checklist_items`, and `checklist_logs` implement daily repeatable checks and history.
- `day_plan_blocks` are reusable time-of-day templates; `day_plan_logs` record whether a day's proposal was accepted, edited, or rejected.

Applying a day plan uses an advisory transaction lock and deterministic `source_key` values. It idempotently upserts the selected blocks as calendar `time_block` events and removes obsolete blocks for that date.

The older `habits`/`habit_logs` tables are still queried by legacy dashboard indicator/stat endpoints but have no current CRUD API. See [Dormant and historical schema](#dormant-and-historical-schema).

### Global search and quick capture

The command palette debounces `/api/search` and searches tasks, notes, projects, bookmarks, and resources in parallel. PostgreSQL trigram indexes support the `ILIKE` search paths. Results contain internal navigation URLs, not raw database records.

Quick capture parses lightweight task syntax in the client, can create tasks or notes, and can optionally attach them to an accessible project. It uses the same task/note services as the full feature pages.

### Notifications

Current notification types are only:

- `project_invitation`
- `project_invitation_accepted`

Project edits still write `project_activity`, but ordinary activity does not create notification-center entries. In development there is no periodic poll. In a deployed build the summary refreshes every 10 minutes while visible, and it also refreshes on initial load, when the tab becomes visible (once it is 30 seconds old), and on panel interaction. Sound is generated in the open web page; there is no push provider or device registration.

### Assistant

The assistant answers questions about the member's own workspace ("what's on my plate today?"). It opens from the sidebar's **Ask** item or ⌘/Ctrl J as a right-hand sheet (`components/assistant/AssistantPanel.js`). It can also draft changes, which only run when the member confirms them.

- **Access.** Two ways in, resolved on every message by `lib/assistant/access.js`:
  - **The workspace key** (env `ANTHROPIC_API_KEY`) runs only the workspace models (`AI_WORKSPACE_MODELS`, default Haiku and Sonnet, with `AI_MODEL`, Haiku, as the default), and only for members an admin approved: `users.ai_assistant_enabled_at` (with `ai_assistant_enabled_by`) now means "may use the workspace key". Its spend counts toward `AI_MONTHLY_BUDGET_USD`.
  - **A member's own key** (Settings → API keys) lets them use the assistant without approval, with any model of that provider an admin offers. A member's own key for a provider always pays for that provider's models, even when they could use the workspace key. Its spend is recorded with `ai_usage.key_source = 'member'` and doesn't count toward the cap.
  Reading and deleting one's own conversations needs neither.
- **Memory.** Members keep up to 50 short notes about themselves in Settings → Memory (`assistant_memories`, `lib/assistant/memory.js`). A new conversation copies them into `ai_chats.memory`, and the adapter sends that copy as a second system block after the cached instructions. Edits apply to new conversations only, so a conversation's prompt never changes underneath its stored reasoning.
- **Flow.** `POST /api/assistant/messages` checks rate limits (8 a minute, 40 an hour per member) and the workspace's monthly spend cap, then streams Server-Sent Events from `lib/assistant/agent.js`. The loop sends the conversation to the model, runs any tool calls as the member, stores the step, and repeats; the sixth call must answer without tools.
- **Actions** (`lib/assistant/actions.js`): `create_task`, `update_task`, `move_tasks`, `add_subtasks`, `create_note`, `append_to_note`, `create_event`, `update_event`, `plan_my_day`, `add_to_sprint`, `complete_routine` and `save_memory` never write when the model calls them. `prepare` checks the change can be made and builds a card from database values, which is stored in `ai_actions` with the validated input, and the model is told it's awaiting confirmation. `POST /api/assistant/actions/[id]` then runs `apply` as the member, re-checking permissions; moving the status off `pending` claims the proposal, so a double click applies once. The gate exists because tool results include teammates' writing, so a planted instruction must not be able to change anything, or copy private notes into a shared project, unseen. Confirming needs no model call: the outcome reaches the model in the next message's context note (`actionUpdatesNote`), so the stored conversation stays append-only. That note can be sent as a system message, so it carries only tool names, ids and server-written text, never a proposal's text. Appending to a note always snapshots a version first. Once a change is confirmed, the query cache refreshes every page's data, including pages kept hidden (see API client and cache behavior). A repeating event is one row and the calendar can't edit a single occurrence, so `update_event` with `scope: "this"` creates a separate event and cancels that occurrence, while `scope: "all"` moves the row by however far the occurrence moved, keeping the series' first date. `plan_my_day` shares `lib/dayPlan.js` with the day plan route, and replaces the blocks an earlier plan put on that day. Two read tools support these: `find_free_time` works out gaps from the calendar so the model doesn't have to, and `get_sprint` reads sprints.
- **Tools** (`lib/assistant/tools.js`) are read-only SQL built on `projectScopedAccessCondition`, so the assistant sees exactly what the member can open. Results carry in-app `href`s and give dates as local wall-clock values with weekdays in the member's timezone. Events come from `listEventsForRange`; workspace search reuses `lib/workspaceSearch.js`, which the command palette also uses.
- **Providers and models.** `lib/ai/models.js` lists providers and models as `provider:model` keys with prices. `lib/ai/providers/` has one adapter per provider behind a neutral contract (documented in `providers/index.js`): Anthropic (official SDK, streamed, prompt caching) and OpenRouter (OpenAI-compatible chat completions over `fetch`, streamed as Server-Sent Events and assembled into one message, with `provider.require_parameters` so requests only reach endpoints that support tools, and the real charge taken from `usage.cost`). Paid OpenRouter models were picked by Artificial Analysis agentic index (40+); the five free ones are the owner's choice, several without a published tool-use score. All are off until an admin's live check passes.
- **Free-model limits.** OpenRouter allows 20 free-model requests a minute and, per account per UTC day, 50 (1,000 once the account has bought $10 of credits), shared across free models; each question uses one request per model call. `/api/assistant/models` returns the member's remaining allowance (`freeQuota`, from OpenRouter's `GET /key`), the panel shows it and disables free models once it's gone, and the message route refuses a free model up front when nothing is left (`code: "free_daily_limit"`).
- **Keys.** `ai_provider_keys` holds one key per member and provider, encrypted with `encryptSecret` (AES-256-GCM, `TOKEN_ENCRYPTION_KEY`); a database check rejects anything unencrypted. Keys are validated with the provider before saving, decrypted only for the request that uses them (`lib/assistant/keys.js`), never returned or logged, and shown as a hint such as `sk-ant-…wxyz`.
- **Model checks.** `lib/assistant/modelCheck.js` asks a model "What's on my plate today?" with the real prompt and tools against a made-up agenda and passes it only if it looks the day up and answers with the task and event. Admins run it from Admin → Models (`ai_model_settings`); a model that isn't on by default can only be offered after it passes, and a failure stops offering it.
- **Switching models.** Members pick a model in the chat, and can change it mid-conversation. Every `model` and `tool_results` row records `provider` and `model`; `lib/ai/providers/history.js` lets each adapter replay its own rows exactly and see other models' replies as plain text (their lookups are left out). Rendering depends only on stored rows, so it is stable across requests.
- **Failures.** If a reply fails before anything is stored, `answerMessage` removes the member's message again (`removeUnansweredInput`, the one exception to append-only: the row is last and nothing was generated against it), a brand-new conversation is deleted, and the panel puts the text back in the box with buttons to switch model.
- **Storage.** `ai_messages` is append-only. Each row is an `input` (the member's text plus the context note with the current local time), a `model` response stored verbatim in a `JSON` (not `JSONB`) column so it replays exactly, or `tool_results`. Never edit or delete individual rows of a live conversation: replayed reasoning blocks and the prompt cache depend on an unchanged history. `ai_usage` holds token counts and estimated cost per model call and survives conversation and account deletion anonymously.

## 11. Database model

### Relationship overview

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : authenticates
    USERS ||--o{ PROJECTS : creates
    USERS ||--o{ PROJECT_MEMBERS : joins
    PROJECTS ||--o{ PROJECT_MEMBERS : contains
    PROJECTS ||--o{ PROJECT_INVITATIONS : invites
    PROJECTS ||--o{ TASKS : groups
    PROJECTS ||--o{ NOTES : shares
    PROJECTS ||--o{ EVENTS : shares
    PROJECTS ||--o{ WHITEBOARDS : shares
    PROJECTS ||--o{ MILESTONES : tracks
    PROJECTS ||--o{ PROJECT_ACTIVITY : records
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ CALENDARS : owns
    CALENDARS ||--o{ EVENTS : contains
    EVENTS ||--o{ EVENT_OCCURRENCE_STATUSES : overrides
    EVENTS ||--o{ EVENT_TASKS : links
    TASKS ||--o{ EVENT_TASKS : links
    TASKS ||--o{ TASK_TAGS : tagged
    TAGS ||--o{ TASK_TAGS : tags
    NOTEBOOKS ||--o{ NOTES : contains
    NOTES ||--o{ NOTE_TAGS : tagged
    TAGS ||--o{ NOTE_TAGS : tags
```

### Active table groups

| Group | Tables | Meaning |
|---|---|---|
| Identity | `users`, `sessions`, `password_resets`, `rate_limit_buckets` | accounts, hashed credentials, password recovery, shared rate limits |
| Google | `google_connections`, `google_oauth_flows` | encrypted long-lived connection and one-time OAuth attempts |
| Projects | `projects`, `project_members`, `project_invitations`, `milestones`, `project_activity`, `notifications` | collaboration and audit/attention |
| Tasks | `tasks`, `tags`, `task_tags`, `task_dependencies` | execution, recurrence, nesting, tags, blockers |
| Calendar | `calendars`, `events`, `event_tasks`, `event_occurrence_statuses` | schedules, linked tasks, recurring-instance status |
| Notes | `notebooks`, `notes`, `note_tags` | knowledge and journals |
| Whiteboards | `whiteboards` | Excalidraw JSON, optimistic version, project link |
| Bookmarks | `bookmark_collections`, `bookmarks`, `bookmark_tags` | saved links and organization |
| Learning | `resources`, `reading_list`, `flashcard_decks`, `flashcards` | resource metadata, reading progress, spaced repetition |
| Routines | `checklist_sections`, `checklist_items`, `checklist_logs`, `day_plan_blocks`, `day_plan_logs` | repeatable daily actions and calendar planning |

Most owned records cascade when a user is deleted. Project links usually use `ON DELETE SET NULL` so deletion of a project does not accidentally delete every item unless the route/account-deletion semantics explicitly do so. Join tables normally cascade with either side.

### Dormant and historical schema

The baseline also creates tables that have no current route/component workflow:

- `reminders`
- `contacts`, `contact_interactions`, `contact_projects`
- `goals`, `key_results`, `goal_tasks`, `goal_projects`
- `api_keys`
- `user_settings` (current theme/notification settings are stored elsewhere)

`habits` and `habit_logs` are partially dormant: dashboard stats still read them, but the current Routines screen writes checklist/day-plan tables and there is no habit CRUD route.

These tables remain because `database.sql` grew from a broader product plan and migrations prioritize safe, convergent upgrades over casually dropping user data. Their presence does **not** mean those features are currently reachable.

`ai_chats` and `ai_messages` also started out dormant; `20261022_ai_assistant.sql` reshaped them for the assistant.

Historical migrations also created these tables and later removed them:

- `integration_jobs`, `job_checkpoints`, `integration_job_locks`
- `push_devices`, `push_notification_deliveries`

## 12. Why migration files exist

`database.sql` and `migrations/` solve different problems:

- `database.sql` answers: “How do I create the large base schema on a brand-new database?”
- A migration answers: “How do I safely move a database that already contains users/data from one released version to the next?”

Editing only `database.sql` cannot update a running production database. Re-running the whole baseline is unsafe because many statements are not intended to rebuild populated tables. Conversely, replaying migrations without a baseline would force a new install to reconstruct years of history. Optimus therefore uses both.

### What `npm run db:migrate` does

`scripts/migrate.mjs`:

1. Requires `DATABASE_URL` and opens a one-connection pool.
2. Takes a PostgreSQL advisory lock so only one migrator runs at once.
3. Creates `schema_migrations(name, checksum, applied_at)` if necessary.
4. If there is no `users` table, applies all of `database.sql` in one transaction and records a synthetic baseline migration.
5. Sorts every `migrations/*.sql` file lexicographically, which is why filenames begin with `YYYYMMDD`.
6. Computes a normalized SHA-256 checksum for every SQL file.
7. Skips a migration already recorded with the same checksum.
8. Refuses to continue if an applied file changed, an unknown applied migration exists, or a retired migration's checksum does not match.
9. Strips only standalone historical `BEGIN`/`COMMIT` markers, then wraps each migration and its ledger insert in one transaction.

The practical rules are:

- Never edit an applied migration.
- Add a new later-dated migration for any schema/data change.
- Keep the fresh baseline compatible with the final migrated result.
- Run both `db:migrate` and `db:verify` after a change.
- Only add a missing historical filename to `retired.json` after deliberate review and with its exact checksum.

### Migration history

| Migration | Why it was added / final effect |
|---|---|
| `20260617_project_collaboration_mvp.sql` | adds project membership, backfills owners, adds event project links, and installs owner-membership trigger |
| `20260618_project_activity_notifications.sql` | adds project activity and per-user notification tables |
| `20260618_project_invitations.sql` | adds pending/accepted/declined collaboration invitations |
| `20260627_notification_live_sync_dedupe.sql` | deduplicates the then-current live notification mechanism; mostly historical after later notification narrowing |
| `20260628_calendar_time_blocking_status_colors.sql` | adds event color, status, and type fields/indexes |
| `20260628_project_invitation_notifications.sql` | represents invitations as persistent notification rows |
| `20260629_event_occurrence_statuses.sql` | adds per-date status overrides for recurring events |
| `20260630_event_completion_notifications.sql` | adds dedupe for a completion-check notification type later removed |
| `20260718_production_hardening.sql` | hashes sessions/reset tokens, adds DB rate limits, default-calendar uniqueness, source keys, and production indexes |
| `20260718_query_indexes.sql` | adds cursor/dashboard query access paths |
| `20260718_reliable_jobs.sql` | historically adds durable integration/notification job tables |
| `20260720_remove_project_access_roles.sql` | removes the abandoned owner/editor/viewer role columns and restores creator/member semantics |
| `20260721_project_item_creators.sql` | adds milestone `created_by` for creator-aware permissions |
| `20260722_release_hardening.sql` | adds idempotent task recurrence, whiteboard versions, missing legacy habit tables, trigram search, and list indexes |
| `20260726_account_deletion.sql` | makes project activity actor nullable with `ON DELETE SET NULL` |
| `20260726_expo_push_delivery.sql` | historically adds Expo device and delivery tables |
| `20260726_mobile_google_oauth.sql` | adds session-bound, hashed-state, encrypted-verifier OAuth flow records |
| `20260726_notification_cursor_pagination.sql` | adds deterministic notification keyset indexes |
| `20260726_push_device_session_scope.sql` | historically binds push devices to exact sessions and discards unverifiable legacy registrations |
| `20260731_in_app_notifications_only.sql` | deletes scheduled alert rows/preferences and removes push tables |
| `20260804_invitation_notifications_only.sql` | deletes all notification types except invitations/acceptances and narrows preferences |
| `20260805_remove_integration_job_queue.sql` | drops integration queue/checkpoint/lock tables because Google sync is now direct |
| `20261021_assistant_opt_in.sql` | adds `users.ai_assistant_enabled_at` on its own, because every signed-in request reads it |
| `20261021_remove_legacy_ai_chats.sql` | deletes conversations left by an earlier AI chat feature, only while the tables are still in their legacy shape |
| `20261022_ai_assistant.sql` | adds the assistant opt-in, reshapes the empty `ai_chats`/`ai_messages` tables into an append-only conversation log (refusing if they hold rows), and adds the `ai_usage` ledger |
| `20261022_member_admin_and_memory.sql` | adds `users.role` and `ai_assistant_enabled_by`, withdraws assistant access members granted themselves, adds `assistant_memories`, and gives each conversation a memory snapshot |
| `20261022_provider_keys_and_model_choice.sql` | adds encrypted `ai_provider_keys` and admin `ai_model_settings`, records the model on each stored response (backfilled), adds `ai_usage.key_source`, and remembers each member's last model |
| `20261031_assistant_actions.sql` | adds `ai_actions`, the changes the assistant has proposed and how each was decided |

`retired.json` records `20260720_project_roles_and_task_recurrence.sql`, an applied historical experiment no longer present as an active SQL file. Its role changes were reversed; its task recurrence requirement is preserved by release hardening.

### Schema verification tools

- `db:verify-baseline` creates a temporary schema, applies the baseline and every migration, checks that a substantial schema exists, then rolls the whole operation back.
- `db:verify` checks migration checksums/pending files, required tables, removed role columns, account-deletion foreign keys, hashed credentials, encrypted OAuth state, duplicate calendars, and orphaned records. `VERIFY_DATABASE_URL` allows checking a restored backup instead of the primary database.
- `test:db` performs destructive fixture writes only when `ALLOW_DATABASE_TESTS=true`; the isolated E2E wrapper supplies a disposable schema.

## 13. Complete API surface

Unless marked public/special, every route below uses `withAuth`. Dynamic segments such as `[id]` are UUIDs validated by the relevant route.

### Authentication, operations, and Google

| Methods | Route | Responsibility |
|---|---|---|
| POST | `/api/auth/signup` | redeem a workspace invitation and create user/session; cookie for web or token for explicit mobile |
| GET | `/api/auth/invitation` | public preview of a pending invitation (email, inviter, expiry) |
| GET, POST | `/api/invitations` | list invitations you sent; issue an invitation (emails it when configured, always returns the link) |
| DELETE | `/api/invitations/[id]` | revoke a pending invitation you sent |
| POST | `/api/auth/login` | authenticate and create session |
| POST | `/api/auth/logout` | delete current session and expire cookie |
| GET | `/api/auth/me` | current user |
| PUT | `/api/auth/profile` | profile/avatar/timezone/password changes |
| DELETE | `/api/auth/account` | permanent password-confirmed deletion |
| POST | `/api/auth/forgot-password` | create reset and send mail |
| POST | `/api/auth/reset-password` | consume reset and revoke sessions |
| POST | `/api/auth/refresh` | explicit mobile bearer-token rotation |
| GET | `/api/auth/sessions` | list current user's devices/sessions |
| DELETE | `/api/auth/sessions/[id]` | revoke one owned session |
| GET | `/api/health` | public readiness checks and release ID |
| GET | `/api/google/auth` | create web/mobile PKCE authorization URL |
| GET | `/api/google/callback` | public Google redirect; consumes protected state |
| GET | `/api/google/status` | connection and synchronized calendar status |
| POST | `/api/google/sync` | direct push/import reconciliation |
| POST | `/api/google/disconnect` | remove connection and Google calendar data linkage |
| GET | `/.well-known/apple-app-site-association` | runtime iOS Universal Link association |
| GET | `/.well-known/assetlinks.json` | runtime Android App Link association |

### Work, knowledge, and planning

| Methods | Route | Responsibility |
|---|---|---|
| GET, POST | `/api/tasks` | filtered/cursor list and create |
| GET, PUT, DELETE | `/api/tasks/[id]` | detail/update/delete |
| POST | `/api/tasks/bulk` | complete/delete/status/archive/reorder |
| POST, PUT, DELETE | `/api/tasks/[id]/subtasks` | child-task operations |
| GET, PUT | `/api/tasks/[id]/dependencies` | blocker links |
| GET, POST | `/api/tags` | user tags |
| GET, POST | `/api/notes` | filtered/cursor list and create |
| GET, PUT, DELETE | `/api/notes/[id]` | detail/update/delete |
| GET, POST | `/api/notebooks` | list/create notebooks |
| PUT, DELETE | `/api/notebooks/[id]` | update/delete notebook |
| GET, POST | `/api/calendars` | list/create calendars |
| GET, PUT, DELETE | `/api/calendars/[id]` | calendar detail/update/delete |
| GET, POST | `/api/events` | bounded range list and create |
| GET, PUT, DELETE | `/api/events/[id]` | event/master/occurrence operations |
| GET, POST | `/api/whiteboards` | filtered/cursor list and create |
| GET, PUT, DELETE | `/api/whiteboards/[id]` | board detail/versioned update/delete |
| POST | `/api/whiteboards/[id]/duplicate` | clone accessible board |
| GET, POST | `/api/bookmarks` | filtered/cursor list and create |
| GET, PUT, DELETE | `/api/bookmarks/[id]` | bookmark detail/update/delete |
| GET, POST | `/api/bookmark-collections` | list/create collections |
| PUT, DELETE | `/api/bookmark-collections/[id]` | update/delete collection |
| GET, POST | `/api/resources` | filtered/cursor list and create metadata |
| GET, PUT, DELETE | `/api/resources/[id]` | resource detail/update/delete |
| GET, POST | `/api/reading-list` | list/create reading items |
| PUT, DELETE | `/api/reading-list/[id]` | update/delete reading item |

### Projects, dashboard, learning, routines, and attention

| Methods | Route | Responsibility |
|---|---|---|
| GET, POST | `/api/projects` | accessible/cursor list and create |
| GET, PUT, DELETE | `/api/projects/[id]` | detailed project/update/delete |
| GET, POST | `/api/projects/[id]/members` | list/invite members |
| DELETE | `/api/projects/[id]/members/[userId]` | remove member |
| PATCH | `/api/project-invitations/[id]` | accept/decline invitation |
| GET | `/api/projects/[id]/activity` | project audit feed |
| GET, POST | `/api/projects/[id]/milestones` | list/create milestones |
| PUT, DELETE | `/api/projects/[id]/milestones/[milestoneId]` | update/delete milestone |
| GET, POST | `/api/sprints` | list/create the member's sprints |
| GET, PUT, DELETE | `/api/sprints/[id]` | sprint with its task record/update/delete |
| POST | `/api/sprints/[id]/start` | start a planned sprint |
| POST | `/api/sprints/[id]/complete` | close the active sprint, optionally carrying unfinished tasks to a planned one |
| POST, DELETE | `/api/sprints/[id]/tasks` | add/remove tasks |
| GET | `/api/dashboard/overview` | aggregate current dashboard |
| GET | `/api/dashboard/stats` | legacy/general counts |
| GET | `/api/dashboard/indicators` | sidebar/routine indicators |
| GET | `/api/search` | cross-domain global search |
| GET | `/api/assistant/settings` | the member's assistant access, who granted it, and the configured model |
| GET, POST | `/api/assistant/memories` | the member's memory; add one |
| PUT, DELETE | `/api/assistant/memories/[id]` | edit or delete one memory |
| GET, POST | `/api/admin/members` | admins only: every member with role, status, latest sign-in and this month's assistant cost; add a member |
| GET, PATCH | `/api/admin/members/[id]` | admins only: one member's details and counts; change profile, role, sign-in access, assistant access or password |
| GET | `/api/admin/usage` | admins only: this month's workspace-key spend against the budget, members' own-key spend, by member and model, and the last 30 days |
| GET, PATCH | `/api/admin/models` | admins only: every model with its check result; offer or stop offering one |
| POST | `/api/admin/models/check` | admins only: run the live model check on the admin's own key (or the workspace key for its provider) |
| GET | `/api/assistant/models` | the models this member can pick and which key pays for each |
| GET | `/api/assistant/keys` | the member's own provider keys, as hints |
| PUT, DELETE | `/api/assistant/keys/[provider]` | check and save a key; remove it |
| POST | `/api/assistant/messages` | send a message; streams the reply as Server-Sent Events |
| POST | `/api/assistant/actions/[id]` | confirm or cancel a change the assistant proposed |
| GET, DELETE | `/api/assistant/conversations` | list conversations; delete all of the member's assistant history |
| GET, DELETE | `/api/assistant/conversations/[id]` | one conversation's messages; delete it |
| GET, POST | `/api/flashcard-decks` | deck list/create |
| GET, PUT, DELETE | `/api/flashcard-decks/[id]` | deck detail/update/delete |
| GET, POST | `/api/flashcard-decks/[id]/cards` | card list/create |
| PUT, DELETE | `/api/flashcard-decks/[id]/cards/[cardId]` | card update/delete |
| POST | `/api/flashcard-decks/[id]/review` | spaced-repetition result |
| GET, POST | `/api/checklist/sections` | today's checklist structure/create |
| PUT, DELETE | `/api/checklist/sections/[id]` | update/delete section |
| POST | `/api/checklist/sections/[id]/items` | add item |
| PUT, DELETE | `/api/checklist/items/[id]` | update/delete item |
| POST | `/api/checklist/log` | toggle one day's completion |
| GET | `/api/checklist/history` | date-range completion history |
| GET, POST | `/api/day-plan/blocks` | reusable block list/create |
| PUT, DELETE | `/api/day-plan/blocks/[id]` | block update/delete |
| POST | `/api/day-plan/blocks/reorder` | reorder blocks |
| GET | `/api/day-plan/status` | one date's accept/edit/reject status |
| POST | `/api/day-plan/apply` | apply block set to calendar idempotently |
| GET, PATCH | `/api/notifications` | cursor history/summary and mark-many-read |
| PATCH | `/api/notifications/[id]` | mark one read |
| GET, PUT | `/api/notifications/preferences` | sound/read-on-view preferences |

## 14. Important library map

### Infrastructure and security

- `db.js`, `databaseUrl.js`: pool, transaction helper, TLS-safe URL resolution
- `apiUtils.js`, `apiValidation.js`: auth wrapper, JSON responses, request validation
- `auth.js`, `authRequest.js`, `sessionTokens.js`, `mobileSession.js`: web/mobile session lifecycle
- `rateLimit.js`: PostgreSQL-backed distributed rate-limit buckets
- `secretEncryption.js`: AES-256-GCM envelope for Google secrets
- `email.js`: password-reset delivery
- `logger.js`, `instrumentation.js`: structured JSON request/error logging
- `safeRemoteMetadata.js`: SSRF-resistant bookmark metadata retrieval
- `cursorPagination.js`, `notificationCursor.js`: opaque keyset cursor encoding/validation

### Access and collaboration

- `projectAccess.js`: membership, invitations, owner/item permission SQL
- `projectActivity.js`, `collaborationActivity.js`: activity recording/listing facade
- `resourceAccess.js`: project/resource/bookmark-collection ownership checks
- `tagAccess.js`, `notebookAccess.js`: private tag/notebook boundaries
- `projectValidation.js`: project payload rules
- `accountDeletion.js`, `accountDeletionValidation.js`, `passwordChange.js`: destructive account/security workflows
- `notifications/*`, `notificationPreferences.js`, `notificationPreferenceStore.js`: current invitation notifications and user preferences

### Calendar and Google

- `events/eventCollectionService.js`, `eventDetailService.js`: route-level use cases
- `events/eventRepository.js`: event/task/calendar SQL
- `events/eventPresenter.js`: viewer-safe response shape
- `events/eventPermissions.js`, `eventSecurity.js`: creator/member rules and redaction
- `events/eventStatusService.js`, `eventOccurrenceStatus.js`: recurring occurrence status
- `events/googleEventSyncService.js`: failure-wrapped direct Google operations
- `eventServerUtils.js`, `eventDisplay.js`, `calendarUtils.js`: validation and UI calculation
- `recurrence.js`, `rruleConverter.js`: virtual recurrence expansion and Google RRULE conversion
- `google.js`, `googleSync.js`: OAuth client and two-way calendar mapping
- `googleOAuthPrimitives.js`, `googleOAuthFlow.js`, `googleOAuthCompletion.js`: secure OAuth state/PKCE lifecycle
- `mobileAppLinks.js`: validated Apple/Android association documents

### Assistant

- `ai/models.js`, `ai/providers/`: model registry, cost estimates, and provider adapters
- `assistant/agent.js`: the provider-neutral tool loop
- `assistant/tools.js`, `assistant/schema.js`: the model's tools and their input validation
- `assistant/actions.js`, `assistant/noteText.js`: proposing and applying changes; plain text to note blocks and HTML
- `assistant/prompt.js`, `assistant/store.js`, `assistant/sse.js`: system prompt, persistence and budget, event streaming
- `assistant/memory.js`, `assistant/usage.js`: member memory and the admin usage summary
- `assistant/access.js`, `assistant/keys.js`: which models a member can use and which key pays; encrypted member keys
- `assistant/modelAdmin.js`, `assistant/modelCheck.js`: which models are offered, and the live check
- `ai/providers/openrouter.js`, `ai/providers/history.js`: the streamed OpenRouter adapter and cross-model conversation rendering
- `assistant/freeLimit.js`: the message shown when the free daily allowance runs out
- `members.js`, `passwords.js`, `userRecord.js`: member administration, password hashing and rules, and the column-tolerant user record
- `workspaceSearch.js`, `projectAccessSql.js`: search and access SQL shared by routes and tools

### Other domain logic

- `taskRecurrence.js`: idempotent next-task creation
- `quickCaptureParser.js`: lightweight capture syntax
- `whiteboardDraftStore.js`: browser IndexedDB draft persistence
- `avatarOptions.js`, `notificationPreferences.js`: controlled option sets
- `utils.js`: dates, class-name joining, and general UI helpers

## 15. Configuration

Use `.env.example` as the contract; put real values in `.env.local` or the hosting provider's secret manager.

| Variable | Required when | Purpose |
|---|---|---|
| `DATABASE_URL` | always | primary PostgreSQL connection |
| `POSTGRES_URL` | optional alternative at runtime | Vercel-style fallback used by app runtime, not by every script |
| `DATABASE_SSL=require` | provider requires TLS | forces certificate-verifying TLS normalization |
| `DB_POOL_MAX` | optional | pool size, default 5 |
| `TOKEN_ENCRYPTION_KEY` | production/Google | independent 32-byte AES key, hex or base64 |
| `JWT_SECRET` | legacy token conversion only | allows explicitly requested legacy Google-token decrypt path |
| `NEXT_PUBLIC_SITE_URL` | production and reset/OAuth links | canonical public origin |
| `RESEND_API_KEY`, `EMAIL_FROM` | password-reset delivery | Resend credentials/from identity |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google integration | OAuth client configuration |
| `MOBILE_GOOGLE_OAUTH_RETURN_URL` | mobile Google flow | exact HTTPS URL ending `/mobile/oauth/google` |
| `MOBILE_APPLE_TEAM_ID`, `MOBILE_IOS_BUNDLE_ID` | iOS App Link | Apple association identity |
| `MOBILE_ANDROID_PACKAGE_NAME`, `MOBILE_ANDROID_SHA256_FINGERPRINTS` | Android App Link | Android association identity/certificates |
| `ANTHROPIC_API_KEY` | assistant | server-side Claude API key; without it the assistant reports that it isn't set up |
| `AI_MODEL` | optional | `provider:model` key from `lib/ai/models.js` for new conversations, default `anthropic:claude-haiku-5-5` |
| `AI_WORKSPACE_MODELS` | optional | comma-separated models the workspace key pays for, same provider as `AI_MODEL`; default Haiku and Sonnet |
| `AI_MONTHLY_BUDGET_USD` | optional | monthly cap on workspace-key spend, default 10; members' own keys don't count |
| `VERIFY_DATABASE_URL` | restored-backup verification | override `db:verify` target |
| `PRODUCTION_URL`, `EXPECTED_RELEASE` | deployment verification | deployed origin and optional expected commit |
| `E2E_BASE_URL`, `ALLOW_DATABASE_TESTS` | test tooling | browser target and explicit fixture-write safety gate |

Production `/api/health` requires database access, email, encryption key, encrypted Google rows/OAuth flows, public URL, fixed mobile return origin, and valid iOS/Android association configuration. Development readiness only requires the database check.

`next.config.mjs` applies CSP, frame denial, MIME sniffing protection, strict referrer/permissions policy, and production HSTS to all paths.

## 16. Developer commands and verification

| Command | What it does |
|---|---|
| `npm install` / `npm ci` | install dependencies |
| `npm run dev` | Next development server |
| `npm run build` | production build |
| `npm start` | serve built application |
| `npm run lint` | ESLint with Next configuration |
| `npm test` | Node tests in `tests/*.test.cjs` |
| `npm run test:db` | real PostgreSQL concurrency/index integration test; requires explicit safety flag |
| `npm run test:e2e` | Playwright critical paths against a production server |
| `npm run test:e2e:isolated` | build a disposable PostgreSQL schema, run DB + E2E tests, then drop only that validated schema |
| `npm run db:migrate` | apply baseline/migrations with ledger/checksums |
| `npm run member:create` | create a member from the command line, e.g. the first admin (`--email`, `--name`, `--admin`, `--assistant`, `--timezone`; password from `NEW_MEMBER_PASSWORD`) |
| `npm run db:verify` | verify applied schema and data invariants |
| `npm run db:verify-baseline` | test baseline + all migrations in a rolled-back temporary schema |
| `npm run tokens:verify` | inspect whether Google tokens use the current key/format |
| `npm run tokens:encrypt` | rewrite Google tokens under `TOKEN_ENCRYPTION_KEY` after backup |
| `npm run prod:verify` | smoke-check deployed readiness/security/routes |
| `npm run verify` | lint, Node tests, build, production dependency audit |

### Test coverage shape

The Node tests focus heavily on contracts and hardening:

- mobile bearer/cookie behavior and atomic refresh
- secure Google state/PKCE/App Links
- account deletion and password-session behavior
- project item and event permissions/redaction
- notification narrowing and cursor pagination
- migration checksum stability, URL TLS, SSRF defense
- direct Google sync, no worker/cron, aggregate reads
- idempotent task recurrence, serialized note saves, versioned whiteboards
- assistant tool permissions, timezone handling, the tool loop with a scripted provider, request shape and cost estimates, run against the real schema in PGlite (`tests/helpers/schema-database.cjs`)

`tests/database-integration.mjs` proves concurrent recurring-task completion creates only one next task and concurrent whiteboard saves reject one stale writer. Playwright covers quick-capture dashboard refresh, retryable dashboard failure UI, and opening the Excalidraw editor.

CI starts PostgreSQL 17 and runs migration, DB verification, lint, Node tests, DB integration, build, dependency audit, and Playwright on Node 22.

## 17. Reliability and security decisions worth preserving

- **Parameterize SQL.** Access helpers often inject only fixed SQL fragments; user values still belong in parameters.
- **Keep authorization in the query/transaction.** Client visibility and the page proxy are not security boundaries.
- **Use row/advisory locks for idempotency.** Recurring completion, day-plan application, account transfer, OAuth consumption, and migration execution rely on them.
- **Do not store raw session/reset/state tokens.** Hash them; encrypt secrets that must be recoverable.
- **Do not weaken the mobile OAuth return URL.** It is fixed to a verified HTTPS origin/path specifically to prevent credential leakage/open redirects.
- **Preserve shared-data deletion semantics.** A simple user cascade would destroy collaborators' work.
- **Keep event presenter redaction.** Project visibility must not leak a collaborator's private calendar/Google identifiers.
- **Keep list queries bounded.** Cursor pagination and the 90-day calendar maximum protect production memory/query cost.
- **Do not remove IndexedDB drafts or `content_version` independently.** They address different whiteboard failure modes.
- **Do not mutate old migrations.** Checksums deliberately make that a deployment failure.

## 18. Known confusing or stale areas

These are useful context for a new maintainer:

1. **Baseline is broader than the live product.** CRM, goals, API key, reminder, and settings tables exist without routes. Treat route/component usage as the feature truth.
2. **“Habits” is now a Routines page.** Its active UI is checklist + day plan, while older habit tables remain and are still read by some aggregate endpoints.
3. **Notifications were deliberately narrowed.** Old migrations mention reminder/completion/push notifications because they document history; later migrations delete/retire them.
4. **Google jobs were deliberately removed.** The current sync is direct. Do not look for a worker that no longer exists.
5. **`jsonwebtoken`/`JWT_SECRET` are historical.** Current sessions are opaque, database-backed tokens.
6. **`appPlan.md` is not guaranteed current.** It represents product planning, not deployed wiring.
7. **`scripts/verify-deployment.mjs` still probes `/api/jobs/integrations`.** That route is absent after the integration queue was removed, so the current deployment verifier will fail with 404 until the stale probe is updated. This is a real inconsistency between the script and the final architecture.
8. **Resources are metadata, not uploaded binaries.** `file_url` is stored, but this repository has no storage-provider upload/delete implementation.
9. **The working tree may contain local changes.** Before editing, use `git status` and preserve unrelated changes; do not assume every difference belongs to the task at hand.

## 19. How to trace or change a feature

For an existing feature, follow this order:

1. Open its page under `src/app/(dashboard)`.
2. Follow imported components under `src/components/<feature>`.
3. Follow the feature hook under `src/hooks`.
4. Find its service object in `src/services/api.js` to learn the endpoint contract.
5. Open the corresponding `src/app/api/.../route.js`.
6. Follow imported access/domain libraries in `src/lib`.
7. Locate every SQL table/column in `database.sql` and later migrations.
8. Search `tests/` for the route, helper, table, or behavior before changing it.

For a new persisted feature/change:

1. Define the final table/column and access model.
2. Add a new dated migration; do not edit an applied one.
3. Keep `database.sql` capable of creating a compatible fresh base.
4. Add parameterized API queries and `withAuth`/access checks.
5. Add the browser service method, hook, components, and page wiring.
6. Add contract/permission tests and database concurrency tests when relevant.
7. Run migration/baseline verification, lint, tests, and build.

## 20. Suggested reading paths

If you are learning the project for the first time:

- **30-minute overview:** `package.json` -> `src/app/(dashboard)/layout.js` -> `DashboardShell.js` -> `services/api.js` -> `apiUtils.js` -> `db.js` -> `database.sql` -> `scripts/migrate.mjs`.
- **Authentication/security:** `auth.js` -> login/signup routes -> `AuthContext.js` -> `rateLimit.js` -> mobile session tests.
- **Collaboration:** `projectAccess.js` -> project/member/invitation routes -> `projectActivity.js` -> permission tests.
- **Most mature domain layering:** event routes -> `lib/events/*` -> `googleSync.js` -> calendar page.
- **Client reliability:** `QueryContext.js`, `queryInvalidation.js`, `useCursorResource.js`, notes page autosave, `WhiteboardCanvas.js`, and production reliability tests.
- **Database evolution:** `database.sql` -> migrations in filename order -> `retired.json` -> migration/verification scripts.

With that model, the codebase is best understood not as many separate applications, but as one Next.js process with a consistent authenticated JSON boundary and PostgreSQL as the source of truth.
