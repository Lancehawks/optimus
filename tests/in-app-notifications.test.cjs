const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const exists = (relativePath) => fs.existsSync(path.join(root, relativePath));

test("the notification center shows invitations, acceptances and reminders only", async () => {
  const { VISIBLE_NOTIFICATION_TYPES, notificationPreferenceSqlClause } = await import(
    path.join(root, "src/lib/notifications/notificationSql.js")
  );
  const queries = read("src/lib/notifications/notificationQueries.js");
  const projectActivity = read("src/lib/projectActivity.js");
  const preferences = read("src/lib/notificationPreferences.js");
  const migration = read("migrations/20260804_invitation_notifications_only.sql");

  assert.deepEqual(VISIBLE_NOTIFICATION_TYPES, [
    "project_invitation",
    "project_invitation_accepted",
    "event_reminder",
    "daily_agenda",
  ]);
  assert.equal(
    notificationPreferenceSqlClause("n"),
    "AND n.type IN ('project_invitation', 'project_invitation_accepted', 'event_reminder', 'daily_agenda')"
  );
  // Push tests are delivered but never listed.
  assert.ok(!VISIBLE_NOTIFICATION_TYPES.includes("push_test"));
  assert.doesNotMatch(queries, /'project_activity'/);
  assert.doesNotMatch(projectActivity, /createProjectActivityNotifications/);
  assert.match(queries, /'project_invitation_accepted'/);
  assert.match(queries, /WHERE \$3 = 'accepted'/);
  assert.doesNotMatch(preferences, /projectActivity|taskReminders/);
  assert.match(migration, /DELETE FROM notifications[\s\S]*type NOT IN \('project_invitation', 'project_invitation_accepted'\)/);
  assert.equal(exists("src/app/api/notifications/sync/route.js"), false);
  assert.equal(exists("src/app/api/notifications/[id]/event-completion/route.js"), false);
});

test("the legacy job queue stays retired; the server runs the push job itself", () => {
  const migration = read("migrations/20260731_in_app_notifications_only.sql");
  const instrumentation = read("src/instrumentation.js");

  // No platform cron: the long-running server schedules the job, and the
  // authenticated endpoint remains for external schedulers.
  assert.equal(exists("vercel.json"), false);
  assert.match(instrumentation, /process\.env\.NEXT_RUNTIME === "nodejs"[\s\S]*isPushSchedulerEnabled\(\)[\s\S]*startPushScheduler\(\)/);
  assert.equal(exists("src/app/api/jobs/push/route.js"), true);
  assert.equal(exists("src/app/api/jobs/integrations/route.js"), false);
  assert.equal(exists("src/app/api/jobs/notifications/route.js"), false);
  assert.equal(exists("src/app/api/notifications/devices/route.js"), false);
  assert.equal(exists("src/lib/pushDelivery.js"), false);
  assert.match(migration, /DELETE FROM integration_jobs[\s\S]*type = 'notification_sync'/);
  assert.match(migration, /DROP TABLE IF EXISTS push_notification_deliveries/);
  assert.match(migration, /DROP TABLE IF EXISTS push_devices/);
});

test("notification refresh avoids continuous development and hidden-tab polling", () => {
  const summaryHook = read("src/hooks/useNotificationSummary.js");
  const center = read("src/components/notifications/NotificationCenter.js");

  assert.match(
    summaryHook,
    /process\.env\.NODE_ENV === "development"\s*\? 0\s*:\s*10 \* 60 \* 1000/
  );
  // TanStack Query pauses interval refetches while the tab is hidden.
  assert.match(summaryHook, /refetchInterval: pollInterval > 0 \? pollInterval : false/);
  assert.doesNotMatch(summaryHook, /refetchIntervalInBackground/);
  assert.match(center, /if \(nextOpen\)[\s\S]*void fetchSummary\(\)/);
});
