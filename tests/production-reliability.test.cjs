const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const exists = (relativePath) => fs.existsSync(path.join(root, relativePath));

test("opaque cursor pagination round-trips and rejects malformed input", async () => {
  const pagination = await import(pathToFileURL(path.join(root, "src/lib/cursorPagination.js")));
  const encoded = pagination.encodeCursor({ createdAt: "2026-07-18T00:00:00.000Z", id: "row-1" });
  assert.deepEqual(
    pagination.decodeCursor(encoded, ["createdAt", "id"]).value,
    { v: 1, createdAt: "2026-07-18T00:00:00.000Z", id: "row-1" }
  );
  assert.equal(pagination.decodeCursor("not-a-cursor", ["id"]).error, "Pagination cursor is invalid");
});

test("authentication dependency failures remain distinct from invalid sessions", () => {
  const auth = read("src/lib/auth.js");
  const apiUtils = read("src/lib/apiUtils.js");
  const authContext = read("src/context/AuthContext.js");

  const getAuthUser = auth.slice(auth.indexOf("export async function getAuthUser"), auth.indexOf("export function getTokenFromRequest"));
  assert.doesNotMatch(getAuthUser, /catch\s*\(/);
  assert.match(apiUtils, /return apiUnavailable\(\)/);
  assert.match(apiUtils, /status:\s*503/);
  assert.match(authContext, /if \(isUnauthorizedError\(error\)\) \{\s*setUser\(null\)/);
});

test("calendar reads are bounded and do not persist derived missed states", () => {
  const collection = read("src/lib/events/eventCollectionService.js");
  const occurrenceStatus = read("src/lib/eventOccurrenceStatus.js");

  assert.match(collection, /Calendar range cannot exceed 90 days/);
  assert.doesNotMatch(collection, /syncMissedEventStatuses/);
  assert.match(collection, /applyMissedEventDisplayStatuses/);
  assert.match(occurrenceStatus, /unnest\(\$1::uuid\[\], \$2::date\[\]\)/);
});

test("dashboard uses aggregate reads and Google synchronization runs directly", () => {
  const dashboard = read("src/app/(dashboard)/dashboard/page.js");
  const overview = read("src/app/api/dashboard/overview/route.js");
  const googleCallback = read("src/app/api/google/callback/route.js");
  const googleCompletion = read("src/lib/googleOAuthCompletion.js");
  const googleSync = read("src/app/api/google/sync/route.js");

  assert.match(dashboard, /useDashboardOverview/);
  assert.doesNotMatch(dashboard, /useTasks\(|useProjects\(|useEvents\(|useDayPlan\(/);
  assert.match(overview, /WITH blocking_rollup AS/);
  assert.match(googleCompletion, /attemptGoogleCalendarSync/);
  assert.doesNotMatch(googleCompletion, /calendarSyncJob|integrationJobs/);
  assert.doesNotMatch(googleCallback, /syncGoogleCalendarSet/);
  assert.match(googleSync, /attemptGoogleCalendarSync/);
  assert.match(googleSync, /Google Calendar synced/);
});

test("Google synchronization has no cron or integration worker", () => {
  // The only scheduled job is push delivery; nothing syncs Google on a timer.
  const crons = exists("vercel.json") ? JSON.parse(read("vercel.json")).crons || [] : [];
  assert.deepEqual(crons.map((cron) => cron.path), ["/api/jobs/push"]);
  assert.equal(exists("src/app/api/jobs/integrations/route.js"), false);
  assert.equal(exists("src/lib/integrationJobs.js"), false);
});

test("event writes commit locally and call Google directly", () => {
  const collection = read("src/lib/events/eventCollectionService.js");
  const detail = read("src/lib/events/eventDetailService.js");
  const directSync = read("src/lib/events/googleEventSyncService.js");
  const googleSync = read("src/lib/googleSync.js");
  const migration = read("migrations/20260805_remove_integration_job_queue.sql");

  assert.match(collection, /transaction\(async \(client\)/);
  assert.match(collection, /attemptGoogleEventUpsert/);
  assert.doesNotMatch(collection, /googleEventUpsertJob|integrationJobs/);
  assert.match(detail, /attemptGoogleEventUpsert/);
  assert.match(detail, /attemptGoogleOccurrenceStatus/);
  assert.match(detail, /attemptGoogleEventDelete/);
  assert.doesNotMatch(detail, /googleEventDeleteJob|integrationJobs/);
  assert.match(detail, /replaceLinkedTasksForEvent\([\s\S]*db: client/);
  assert.match(directSync, /await operation\(\)/);
  assert.match(directSync, /googleSync: "failed"/);
  assert.doesNotMatch(directSync, /completeIntegrationJob|retryQueued/);
  assert.match(googleSync, /export async function pushPendingEventsToGoogle/);
  assert.match(googleSync, /e\.updated_at > e\.synced_at/);
  assert.match(migration, /DROP TABLE IF EXISTS integration_jobs/);
  assert.match(migration, /DROP TABLE IF EXISTS integration_job_locks/);
});

test("task, note, and project list failures render retryable error states", () => {
  const tasks = read("src/app/(dashboard)/tasks/page.js");
  const notes = read("src/app/(dashboard)/notes/page.js");
  const projects = read("src/app/(dashboard)/projects/page.js");

  for (const page of [tasks, notes, projects]) {
    assert.match(page, /\bisLoading, error, refetch\b/);
    assert.match(page, /<ErrorState/);
    assert.match(page, /onRetry=\{refetch\}/);
  }
  assert.match(tasks, /error && tasks\.length === 0/);
  assert.match(notes, /error && notes\.length === 0/);
  assert.match(projects, /error && projects\.length === 0/);
});

test("note autosave flushes pending content and titles and serializes updates", () => {
  const editor = read("src/components/notes/NoteEditor.js");
  const notes = read("src/app/(dashboard)/notes/page.js");

  assert.match(editor, /pendingChangeRef\.current = \{ blocks: editor\.document, onChange \}/);
  assert.match(editor, /return pending\.onChange\?\.\(\{ content: html, contentBlocks: pending\.blocks \}\)/);
  assert.match(editor, /flushOnPageHide\(\);/);
  assert.match(notes, /trackNoteSave\(noteId, \{ content, contentBlocks \}\)/);
  assert.match(notes, /pendingTitleSaveRef\.current = \{ noteId, title \}/);
  assert.match(notes, /const previous = noteSaveQueuesRef\.current\.get\(noteId\)/);
  assert.match(notes, /await flushAllPendingSaves\(\);\s*const data = await noteService\.get/);
  assert.match(notes, /Not saved .* Retry/);
});

test("successful mutations invalidate cached reads and refresh the dashboard", async () => {
  const api = read("src/services/api.js");
  const provider = read("src/context/QueryContext.js");
  const lists = read("src/hooks/useCursorResource.js");
  const { queryRootsChangedBy } = await import(pathToFileURL(path.join(root, "src/lib/queryInvalidation.js")));

  assert.match(api, /if \(method !== "GET" && typeof window !== "undefined"\) \{\s*window\.dispatchEvent\(new CustomEvent\(DATA_CHANGED_EVENT/);
  assert.match(provider, /window\.addEventListener\(DATA_CHANGED_EVENT, handleDataChanged\)/);
  assert.match(provider, /invalidateQueries\(\{ queryKey: \[written\], refetchType \}\)/);
  // A background refresh keeps the list on screen instead of clearing it.
  assert.doesNotMatch(lists, /setItems\(\[\]\)/);

  assert.deepEqual(queryRootsChangedBy("/tasks/42"), ["tasks", "projects", "sprints", "events", "day-plan", "dashboard"]);
  assert.deepEqual(queryRootsChangedBy("/sprints/7/tasks"), ["sprints", "tasks"]);
  // A confirmed assistant action can change anything; its settings change nothing cached.
  assert.equal(queryRootsChangedBy("/assistant/actions/9"), null);
  assert.deepEqual(queryRootsChangedBy("/assistant/settings"), []);
  assert.ok(queryRootsChangedBy("/checklist/log").includes("dashboard"));
  assert.ok(queryRootsChangedBy("/events?x=1").includes("dashboard"));
  assert.equal(queryRootsChangedBy("/notes/42")[0], "notes");
  assert.deepEqual(queryRootsChangedBy("/notes/assist"), []);
  assert.equal(queryRootsChangedBy("/project-invitations/7"), null);
  assert.equal(queryRootsChangedBy("/auth/profile"), null);
});

test("project activity is written after the response, outside save transactions", () => {
  const activity = read("src/lib/projectActivity.js");
  assert.match(activity, /after\(\(\) => recordProjectActivity\(entry\)\)/);

  for (const file of [
    "src/app/api/tasks/route.js",
    "src/app/api/tasks/[id]/route.js",
    "src/app/api/notes/route.js",
    "src/app/api/notes/[id]/route.js",
    "src/app/api/projects/[id]/route.js",
    "src/app/api/projects/[id]/members/route.js",
    "src/app/api/projects/[id]/members/[userId]/route.js",
    "src/app/api/project-invitations/[id]/route.js",
    "src/lib/events/eventCollectionService.js",
    "src/lib/events/eventDetailService.js",
  ]) {
    const source = read(file);
    assert.match(source, /recordProjectActivityAfterResponse\(/, file);
    assert.doesNotMatch(source, /recordProjectActivity\(|strict: true/, file);
  }
});

test("query caches belong to one member and autosaves don't refetch what's on screen", () => {
  const api = read("src/services/api.js");
  const provider = read("src/context/QueryContext.js");

  assert.match(provider, /browserQueryClientUserId !== userId[\s\S]*browserQueryClient\?\.clear\(\)/);
  assert.match(api, /update: \(id, data\) => fetchAPI\(`\/notes\/\$\{id\}`, \{ method: "PUT", body: data, refreshVisible: false \}\)/);
  assert.match(api, /update: \(id, data\) => fetchAPI\(`\/whiteboards\/\$\{id\}`, \{ method: "PUT", body: data, refreshVisible: false \}\)/);
});

test("recurring completion is transition-based and idempotent across single and bulk writes", async () => {
  const recurrence = await import(pathToFileURL(path.join(root, "src/lib/taskRecurrence.js")));
  const single = read("src/app/api/tasks/[id]/route.js");
  const bulk = read("src/app/api/tasks/bulk/route.js");
  const migration = read("migrations/20260722_release_hardening.sql");

  assert.equal(recurrence.nextDueDate("2026-01-31T12:00:00.000Z", "monthly"), "2026-02-28T12:00:00.000Z");
  assert.match(single, /taskBeforeUpdate\.status !== "done"/);
  assert.match(single, /SELECT \* FROM tasks WHERE id = \$1 FOR UPDATE/);
  assert.match(bulk, /transitions = eligible\.rows\.filter\(\(task\) => task\.status !== "done"\)/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_recurrence_source_unique/);
  assert.match(recurrence.createNextRecurringTask.toString(), /ON CONFLICT \(recurrence_source_task_id\)/);
});

test("whiteboards serialize saves, preserve a local draft, and reject stale versions", () => {
  const canvas = read("src/components/whiteboards/WhiteboardCanvas.js");
  const route = read("src/app/api/whiteboards/[id]/route.js");
  const migration = read("migrations/20260722_release_hardening.sql");

  assert.match(canvas, /while \(latestDataRef\.current\)/);
  assert.match(canvas, /saveWhiteboardDraft/);
  assert.match(canvas, /if \(!latestDataRef\.current\) latestDataRef\.current = snapshot/);
  assert.match(route, /content_version = content_version \+ 1/);
  assert.match(route, /status: 409/);
  assert.match(migration, /content_version INTEGER NOT NULL DEFAULT 1/);
});

test("audited resource failures expose retry state instead of empty success", () => {
  const files = [
    "src/app/(dashboard)/calendar/page.js",
    "src/app/(dashboard)/dashboard/page.js",
    "src/components/library/StudyLibrary.js",
    "src/app/(dashboard)/whiteboards/page.js",
    "src/components/checklist/ChecklistView.js",
    "src/components/day-plan/DayPlannerView.js",
    "src/components/projects/ProjectDetail.js",
  ];
  for (const file of files) {
    const source = read(file);
    assert.match(source, /ErrorState/);
    assert.match(source, /onRetry/);
  }
});
