const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { createSchemaDatabase } = require("./helpers/schema-database.cjs");

process.env.TOKEN_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

const root = path.resolve(__dirname, "..");
const load = (relativePath) => import(path.join(root, relativePath));

const EXPO_TOKEN = "ExponentPushToken[abcdefghijklmnop1234]";
const OTHER_EXPO_TOKEN = "ExponentPushToken[zyxwvutsrqponm98765]";
const WEB_SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  keys: {
    p256dh: "B".padEnd(87, "a"),
    auth: "c".repeat(22),
  },
};

async function insertUser(db, email, preferences = {}) {
  const result = await db.query(
    `INSERT INTO users (email, password_hash, full_name, preferences)
     VALUES ($1, 'x', $1, $2::jsonb) RETURNING id`,
    [email, JSON.stringify(preferences)]
  );
  return result.rows[0].id;
}

async function insertSession(db, userId, token, { expired = false } = {}) {
  const { hashSessionToken } = await load("src/lib/sessionTokens.js");
  const result = await db.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 hour')) RETURNING id`,
    [userId, hashSessionToken(token), expired ? -1 : 24]
  );
  return result.rows[0].id;
}

async function insertNotification(db, userId, type, fields = {}) {
  const result = await db.query(
    `INSERT INTO notifications (user_id, type, title, body, read_at, created_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW())) RETURNING id`,
    [userId, type, fields.title || "Title", fields.body || "Body", fields.readAt || null, fields.createdAt || null]
  );
  return result.rows[0].id;
}

function expoRegistration(installationId, token = EXPO_TOKEN) {
  return {
    channel: "expo",
    platform: "android",
    installationId,
    destination: token,
    deviceName: "Pixel",
    appVersion: "1.0.0",
  };
}

async function deliveries(db) {
  return (await db.query(
    "SELECT notification_id, subscription_id, status, attempts, ticket_id, last_error FROM push_deliveries ORDER BY created_at"
  )).rows;
}

// --- Validation -------------------------------------------------------------

test("registrations accept Expo tokens and push-service subscriptions only", async () => {
  const { normalizePushRegistration, isAllowedWebPushEndpoint } = await load("src/lib/push/validation.js");

  const expo = normalizePushRegistration({
    channel: "expo",
    platform: "Android",
    installationId: "android-install-1",
    token: EXPO_TOKEN,
  });
  assert.equal(expo.value.platform, "android");
  assert.equal(expo.value.destination, EXPO_TOKEN);

  assert.match(normalizePushRegistration({ channel: "expo", platform: "android", installationId: "android-install-1", token: "nope" }).error, /Expo push token/);
  assert.match(normalizePushRegistration({ channel: "sms", installationId: "android-install-1" }).error, /channel/);
  assert.match(normalizePushRegistration({ channel: "expo", platform: "android", installationId: "short", token: EXPO_TOKEN }).error, /installationId/);

  const web = normalizePushRegistration({ channel: "web", installationId: "web-1234567", subscription: WEB_SUBSCRIPTION });
  assert.equal(web.value.platform, "web");
  assert.deepEqual(JSON.parse(web.value.destination), WEB_SUBSCRIPTION);

  // The server POSTs to the endpoint, so only real push services are allowed.
  for (const endpoint of [
    "https://web.push.apple.com/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) {
    assert.equal(isAllowedWebPushEndpoint(endpoint), true, endpoint);
  }
  for (const endpoint of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/push",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user:pass@fcm.googleapis.com/x",
    "https://evil.example/web.push.apple.com",
    "https://notify.windows.com.evil.example/x",
  ]) {
    assert.equal(isAllowedWebPushEndpoint(endpoint), false, endpoint);
  }
  assert.ok(normalizePushRegistration({
    channel: "web",
    installationId: "web-1234567",
    subscription: { ...WEB_SUBSCRIPTION, keys: { p256dh: "short", auth: "x" } },
  }).error);
});

test("notification preferences default on and reject invalid values", async () => {
  const { normalizeNotificationPreferences } = await load("src/lib/notificationPreferences.js");

  assert.deepEqual(normalizeNotificationPreferences(), {
    soundEnabled: true,
    markReadOnView: true,
    eventReminders: true,
    reminderLeadMinutes: 10,
    dailyAgenda: true,
    dailyAgendaTime: "08:00",
    collaborationPush: true,
    showPreviews: true,
  });
  const custom = normalizeNotificationPreferences({
    eventReminders: false,
    reminderLeadMinutes: 30,
    dailyAgendaTime: "07:15",
    showPreviews: false,
  });
  assert.equal(custom.eventReminders, false);
  assert.equal(custom.reminderLeadMinutes, 30);
  assert.equal(custom.dailyAgendaTime, "07:15");
  assert.equal(custom.showPreviews, false);
  assert.equal(normalizeNotificationPreferences({ reminderLeadMinutes: 7 }).reminderLeadMinutes, 10);
  assert.equal(normalizeNotificationPreferences({ dailyAgendaTime: "25:00" }).dailyAgendaTime, "08:00");
});

test("push content shows details only when previews are on", async () => {
  const { buildPushContent, internalHref } = await load("src/lib/push/payload.js");
  const reminder = {
    id: "n1",
    type: "event_reminder",
    title: "Design review",
    body: "In 10 min · 10:30 am – 11:00 am",
    metadata: { href: "/calendar?date=2026-11-23" },
    entity_type: "event",
    entity_id: "e1",
  };

  assert.deepEqual(buildPushContent(reminder), {
    title: "Design review",
    body: "In 10 min · 10:30 am – 11:00 am",
    data: { notificationId: "n1", type: "event_reminder", href: "/calendar?date=2026-11-23", entityType: "event", entityId: "e1" },
  });
  const hidden = buildPushContent(reminder, { showPreviews: false });
  assert.equal(hidden.title, "Optimus");
  assert.doesNotMatch(hidden.body, /Design review/);

  const invitation = buildPushContent({ id: "n2", type: "project_invitation", actor_name: "Asha", project_name: "Launch", metadata: {} });
  assert.equal(invitation.body, "Asha invited you to Launch");
  assert.equal(invitation.data.href, "/projects");

  assert.equal(internalHref("//evil.example"), null);
  assert.equal(internalHref("https://evil.example"), null);
  assert.equal(internalHref("/tasks"), "/tasks");
  assert.equal(buildPushContent({ id: "n3", type: "daily_agenda", metadata: { href: "javascript:alert(1)" } }).data.href, "/dashboard");
});

// --- Subscriptions ------------------------------------------------------------

test("a registration is bound to its session and removed with it", async () => {
  const db = await createSchemaDatabase();
  const { registerPushSubscription, findPushSubscription } = await load("src/lib/push/subscriptions.js");
  const member = await insertUser(db, "member@example.com");
  const sessionId = await insertSession(db, member, "member-token");

  assert.equal(await registerPushSubscription(db, member, "wrong-token", expoRegistration("android-install-1")), null);

  const registered = await registerPushSubscription(db, member, "member-token", expoRegistration("android-install-1"));
  assert.equal(registered.channel, "expo");
  const stored = (await db.query("SELECT session_id, destination_ciphertext FROM push_subscriptions")).rows[0];
  assert.equal(stored.session_id, sessionId);
  assert.match(stored.destination_ciphertext, /^enc:v1:/);
  assert.doesNotMatch(stored.destination_ciphertext, /ExponentPushToken/);

  // Registering again refreshes the same row instead of adding another.
  await registerPushSubscription(db, member, "member-token", expoRegistration("android-install-1", OTHER_EXPO_TOKEN));
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM push_subscriptions")).rows[0].count, 1);
  assert.ok(await findPushSubscription(db, member, "android-install-1"));

  // Signing out deletes the session, and the registration with it.
  await db.query("DELETE FROM sessions WHERE id = $1", [sessionId]);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM push_subscriptions")).rows[0].count, 0);
});

test("a device held by another live account is refused until that session ends", async () => {
  const db = await createSchemaDatabase();
  const { registerPushSubscription, PushSubscriptionConflictError } = await load("src/lib/push/subscriptions.js");
  const first = await insertUser(db, "first@example.com");
  const second = await insertUser(db, "second@example.com");
  const firstSession = await insertSession(db, first, "first-token");
  await insertSession(db, second, "second-token");

  await registerPushSubscription(db, first, "first-token", expoRegistration("android-install-1"));
  await assert.rejects(
    registerPushSubscription(db, second, "second-token", expoRegistration("android-install-1")),
    PushSubscriptionConflictError
  );

  // Once the first account's session has expired, the device can move.
  await db.query("UPDATE sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [firstSession]);
  const moved = await registerPushSubscription(db, second, "second-token", expoRegistration("android-install-1"));
  assert.ok(moved);
  const owners = (await db.query("SELECT user_id FROM push_subscriptions")).rows;
  assert.deepEqual(owners, [{ user_id: second }]);
});

// --- Delivery -------------------------------------------------------------------

async function seedDeliveryScenario() {
  const db = await createSchemaDatabase();
  const { registerPushSubscription } = await load("src/lib/push/subscriptions.js");
  const member = await insertUser(db, "member@example.com");
  await insertSession(db, member, "member-token");
  const android = await registerPushSubscription(db, member, "member-token", expoRegistration("android-install-1"));
  const browser = await registerPushSubscription(db, member, "member-token", {
    channel: "web",
    platform: "web",
    installationId: "web-1234567",
    destination: JSON.stringify(WEB_SUBSCRIPTION),
    deviceName: "iPhone · Optimus app",
    appVersion: null,
  });
  // Notifications must be newer than the subscriptions to be pushed.
  await db.query("UPDATE push_subscriptions SET created_at = NOW() - INTERVAL '10 minutes'");
  return { db, member, android, browser };
}

function recordingSenders({ expo, web } = {}) {
  const calls = { expo: [], web: [] };
  return {
    calls,
    senders: {
      expo: async (messages) => {
        calls.expo.push(...messages);
        return messages.map((message, index) => (expo ? expo(message, index) : { status: "ok", id: `ticket-${index}` }));
      },
      web: async (subscription, payload, options) => {
        calls.web.push({ subscription, payload, options });
        return web ? web(subscription, payload) : { outcome: "sent" };
      },
      expoReceipts: async () => ({}),
    },
  };
}

test("pushes go to every live device of the recipient, once", async () => {
  const { db, member } = await seedDeliveryScenario();
  const { enqueuePushDeliveries, dispatchPushDeliveries } = await load("src/lib/push/delivery.js");
  const reminder = await insertNotification(db, member, "event_reminder", { title: "Standup", body: "In 10 min" });

  assert.equal(await enqueuePushDeliveries(db, { notificationIds: [reminder] }), 2);
  // Enqueueing again (request + cron sweep) never duplicates.
  assert.equal(await enqueuePushDeliveries(db), 0);

  const { calls, senders } = recordingSenders();
  assert.equal(await dispatchPushDeliveries(db, { senders }), 2);

  assert.equal(calls.expo.length, 1);
  assert.equal(calls.expo[0].to, EXPO_TOKEN);
  assert.equal(calls.expo[0].title, "Standup");
  assert.equal(calls.expo[0].priority, "high");
  assert.equal(calls.expo[0].channelId, "reminders");
  assert.equal(calls.web.length, 1);
  assert.equal(calls.web[0].subscription.endpoint, WEB_SUBSCRIPTION.endpoint);
  assert.equal(calls.web[0].payload.title, "Standup");

  const rows = await deliveries(db);
  assert.deepEqual(rows.map((row) => row.status), ["sent", "sent"]);
  assert.ok(rows.some((row) => row.ticket_id === "ticket-0"));

  // Nothing is left to send.
  assert.equal(await dispatchPushDeliveries(db, { senders }), 0);
});

test("read, old, unwanted and other members' notifications are not pushed", async () => {
  const { db, member } = await seedDeliveryScenario();
  const { enqueuePushDeliveries, dispatchPushDeliveries } = await load("src/lib/push/delivery.js");
  const outsider = await insertUser(db, "outsider@example.com");

  await insertNotification(db, member, "event_reminder", { readAt: new Date().toISOString() });
  await insertNotification(db, member, "event_reminder", { createdAt: new Date(Date.now() - 2 * 3600_000).toISOString() });
  await insertNotification(db, member, "project_activity");
  await insertNotification(db, outsider, "event_reminder");
  assert.equal(await enqueuePushDeliveries(db), 0);

  // Invitation pushes follow their own switch.
  await db.query(
    `UPDATE users SET preferences = '{"notificationPreferences": {"collaborationPush": false}}'::jsonb WHERE id = $1`,
    [member]
  );
  await insertNotification(db, member, "project_invitation");
  assert.equal(await enqueuePushDeliveries(db), 0);

  // A notification read after it was queued is cancelled, not sent.
  const queued = await insertNotification(db, member, "daily_agenda");
  assert.equal(await enqueuePushDeliveries(db), 2);
  await db.query("UPDATE notifications SET read_at = NOW() WHERE id = $1", [queued]);
  const { calls, senders } = recordingSenders();
  await dispatchPushDeliveries(db, { senders });
  assert.equal(calls.expo.length + calls.web.length, 0);
  assert.deepEqual((await deliveries(db)).map((row) => row.status), ["cancelled", "cancelled"]);
});

test("uninstalled devices are removed, temporary failures retried with backoff", async () => {
  const { db, member, android, browser } = await seedDeliveryScenario();
  const { enqueuePushDeliveries, dispatchPushDeliveries, MAX_PUSH_ATTEMPTS } = await load("src/lib/push/delivery.js");
  await insertNotification(db, member, "push_test");
  await enqueuePushDeliveries(db);

  const { senders } = recordingSenders({
    expo: () => ({ status: "error", details: { error: "DeviceNotRegistered" } }),
    web: () => ({ outcome: "retry", error: "WebPush503" }),
  });
  await dispatchPushDeliveries(db, { senders });

  const remaining = (await db.query("SELECT id FROM push_subscriptions")).rows.map((row) => row.id);
  assert.deepEqual(remaining, [browser.id]);
  assert.ok(!remaining.includes(android.id));

  const [retry] = await deliveries(db);
  assert.equal(retry.status, "pending");
  assert.equal(retry.attempts, 1);
  assert.equal(retry.last_error, "WebPush503");
  const waiting = (await db.query("SELECT available_at > NOW() AS later FROM push_deliveries")).rows[0];
  assert.equal(waiting.later, true);

  // After the last allowed attempt the delivery fails for good.
  await db.query("UPDATE push_deliveries SET available_at = NOW(), attempts = $1", [MAX_PUSH_ATTEMPTS - 1]);
  await dispatchPushDeliveries(db, { senders });
  assert.equal((await deliveries(db))[0].status, "failed");

  // A subscription the push service no longer knows is deleted.
  await insertNotification(db, member, "push_test");
  await enqueuePushDeliveries(db);
  await dispatchPushDeliveries(db, {
    senders: recordingSenders({ web: () => ({ outcome: "gone", error: "WebPush410" }) }).senders,
  });
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM push_subscriptions")).rows[0].count, 0);
});

test("Expo receipts confirm delivery or remove the device", async () => {
  const { db, member, android } = await seedDeliveryScenario();
  const { enqueuePushDeliveries, dispatchPushDeliveries, processExpoReceipts } = await load("src/lib/push/delivery.js");
  await db.query("DELETE FROM push_subscriptions WHERE channel = 'web'");
  await insertNotification(db, member, "push_test");
  await insertNotification(db, member, "push_test");
  await enqueuePushDeliveries(db);
  await dispatchPushDeliveries(db, { senders: recordingSenders().senders });
  await db.query("UPDATE push_deliveries SET receipt_check_at = NOW() - INTERVAL '1 minute'");

  await processExpoReceipts(db, {
    senders: { expoReceipts: async (ids) => ({ [ids[0]]: { status: "ok" } }) },
  });
  const statuses = (await db.query("SELECT status, receipt_check_at > NOW() AS later FROM push_deliveries ORDER BY status")).rows;
  assert.deepEqual(statuses, [{ status: "delivered", later: null }, { status: "sent", later: true }]);

  await db.query("UPDATE push_deliveries SET receipt_check_at = NOW() - INTERVAL '1 minute' WHERE status = 'sent'");
  await processExpoReceipts(db, {
    senders: { expoReceipts: async (ids) => ({ [ids[0]]: { status: "error", details: { error: "DeviceNotRegistered" } } }) },
  });
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE id = $1", [android.id])).rows[0].count, 0);
});

// --- Reminders --------------------------------------------------------------------

function event(fields) {
  return {
    all_day: false,
    event_type: "event",
    status: "scheduled",
    location: null,
    project_id: null,
    project_name: null,
    ...fields,
  };
}

test("event reminders fire once inside the lead window", async () => {
  const db = await createSchemaDatabase();
  const { createEventRemindersForUser } = await load("src/lib/push/reminders.js");
  const member = await insertUser(db, "member@example.com");
  const teammate = await insertUser(db, "teammate@example.com");
  const user = { id: member, timezone: "Asia/Kolkata", notification_preferences: { reminderLeadMinutes: 10 } };
  const now = new Date("2026-11-23T04:50:00Z"); // 10:20 IST
  const at = (minutes) => new Date(now.getTime() + minutes * 60_000).toISOString();

  const events = [
    event({ id: "11111111-1111-1111-1111-111111111111", user_id: member, title: "Standup", start_time: at(10), end_time: at(25), location: "Room 4" }),
    event({ id: "22222222-2222-2222-2222-222222222222", user_id: member, title: "Later", start_time: at(11), end_time: at(30) }),
    event({ id: "33333333-3333-3333-3333-333333333333", user_id: member, title: "Done", start_time: at(5), end_time: at(20), status: "done" }),
    event({ id: "44444444-4444-4444-4444-444444444444", user_id: member, title: "Holiday", start_time: at(5), end_time: at(60 * 24), all_day: true }),
    event({ id: "55555555-5555-5555-5555-555555555555", user_id: teammate, title: "Their focus", start_time: at(5), end_time: at(60), event_type: "focus", project_id: "p" }),
    event({ id: "66666666-6666-6666-6666-666666666666___2026-11-23", _masterEventId: "66666666-6666-6666-6666-666666666666", user_id: teammate, title: "Team sync", start_time: at(3), end_time: at(30), project_id: "p", project_name: "Launch" }),
  ];
  const sources = { db, listEvents: async () => events };

  const created = await createEventRemindersForUser(sources, user, now);
  assert.equal(created.length, 2);
  const rows = (await db.query(
    "SELECT title, body, entity_id::text, metadata, dedupe_key FROM notifications ORDER BY title"
  )).rows;
  assert.deepEqual(rows.map((row) => row.title), ["Standup", "Team sync"]);
  assert.equal(rows[0].body, "In 10 min · 10:30 am – 10:45 am · Room 4");
  assert.equal(rows[0].metadata.href, "/calendar?date=2026-11-23");
  assert.equal(rows[1].entity_id, "66666666-6666-6666-6666-666666666666");
  assert.match(rows[1].body, /Launch$/);
  assert.match(rows[1].dedupe_key, /^event:66666666-6666-6666-6666-666666666666:2026-11-23T04:53:00.000Z$/);

  // The next minute's run does not repeat them; "Later" has now entered its
  // own 10-minute window.
  const nextRun = await createEventRemindersForUser(sources, user, new Date(now.getTime() + 60_000));
  assert.equal(nextRun.length, 1);
  const titles = (await db.query("SELECT title FROM notifications ORDER BY title")).rows.map((row) => row.title);
  assert.deepEqual(titles, ["Later", "Standup", "Team sync"]);

  // Turned off, nothing is created.
  const off = { ...user, notification_preferences: { eventReminders: false } };
  await db.query("DELETE FROM notifications");
  assert.deepEqual(await createEventRemindersForUser(sources, off, now), []);
});

test("the morning agenda goes out once, within its window", async () => {
  const db = await createSchemaDatabase();
  const { createDailyAgendaForUser } = await load("src/lib/push/reminders.js");
  const member = await insertUser(db, "member@example.com");
  for (const [title, dueDate, status] of [
    ["Today one", "2026-11-23", "todo"],
    ["Today two", "2026-11-23", "in_progress"],
    ["Today done", "2026-11-23", "done"],
    ["Overdue", "2026-11-20", "todo"],
    ["Future", "2026-11-25", "todo"],
  ]) {
    await db.query(
      "INSERT INTO tasks (user_id, title, due_date, status) VALUES ($1, $2, $3, $4)",
      [member, title, dueDate, status]
    );
  }
  const user = { id: member, timezone: "Asia/Kolkata", notification_preferences: { dailyAgendaTime: "08:00" } };
  const listEvents = async () => [
    event({ id: "77777777-7777-7777-7777-777777777777", user_id: member, title: "Review", start_time: "2026-11-23T05:00:00Z", end_time: "2026-11-23T06:00:00Z" }),
  ];
  const sources = { db, listEvents };

  // 07:59 IST: too early.
  assert.deepEqual(await createDailyAgendaForUser(sources, user, new Date("2026-11-23T02:29:00Z")), []);
  // 08:30 IST: sent.
  const created = await createDailyAgendaForUser(sources, user, new Date("2026-11-23T03:00:00Z"));
  assert.equal(created.length, 1);
  const agenda = (await db.query("SELECT title, body, dedupe_key FROM notifications")).rows[0];
  assert.equal(agenda.title, "Your day");
  assert.equal(agenda.body, "2 tasks due · 1 overdue · 1 event. First up: Review at 10:30 am");
  assert.equal(agenda.dedupe_key, "agenda:2026-11-23");
  // Not again the same day.
  assert.deepEqual(await createDailyAgendaForUser(sources, user, new Date("2026-11-23T03:30:00Z")), []);

  // A day with nothing on it sends nothing; 11:30 IST is past the window anyway.
  const quiet = await insertUser(db, "quiet@example.com");
  const quietUser = { id: quiet, timezone: "Asia/Kolkata", notification_preferences: {} };
  assert.deepEqual(await createDailyAgendaForUser({ db, listEvents: async () => [] }, quietUser, new Date("2026-11-23T03:00:00Z")), []);
  assert.deepEqual(await createDailyAgendaForUser(sources, { ...user, id: quiet }, new Date("2026-11-23T06:00:00Z")), []);
});

// --- Self-hosting -------------------------------------------------------------------

test("the server runs the push job itself on long-running production hosts", async () => {
  const { isPushSchedulerEnabled } = await load("src/lib/push/schedulerSettings.js");

  assert.equal(isPushSchedulerEnabled({ NODE_ENV: "production" }), true);
  assert.equal(isPushSchedulerEnabled({ NODE_ENV: "production", PUSH_SCHEDULER: "off" }), false);
  assert.equal(isPushSchedulerEnabled({ NODE_ENV: "development" }), false);
  assert.equal(isPushSchedulerEnabled({ NODE_ENV: "development", PUSH_SCHEDULER: "on" }), true);
  // Serverless timers don't survive between requests.
  assert.equal(isPushSchedulerEnabled({ NODE_ENV: "production", VERCEL: "1" }), false);
});

test("only the configured proxy header can set the client IP", async () => {
  const { getClientIp } = await load("src/lib/clientIp.js");
  // A minimal stand-in for Request#headers (lower-cased lookups).
  const request = (headers) => ({
    headers: { get: (name) => headers[Object.keys(headers).find((key) => key.toLowerCase() === name)] ?? null },
  });
  const spoofed = { "x-vercel-forwarded-for": "6.6.6.6", "cf-connecting-ip": "6.6.6.6" };

  // Coolify's Traefik sets X-Real-Ip; headers a client can set itself are ignored.
  assert.equal(getClientIp(request({ ...spoofed, "x-real-ip": "203.0.113.7" }), {}), "203.0.113.7");
  assert.equal(getClientIp(request(spoofed), {}), null);
  assert.equal(
    getClientIp(request({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }), { CLIENT_IP_HEADER: "X-Forwarded-For" }),
    "198.51.100.2"
  );
  assert.equal(getClientIp(request({ "cf-connecting-ip": "192.0.2.9" }), { CLIENT_IP_HEADER: "cf-connecting-ip" }), "192.0.2.9");
  assert.equal(getClientIp(request({ "x-vercel-forwarded-for": "192.0.2.10" }), { VERCEL: "1" }), "192.0.2.10");
});

test("readiness checks Apple's association file only when an iOS app exists", async () => {
  const { isIosAppConfigured } = await load("src/lib/mobileAppLinks.js");
  assert.equal(isIosAppConfigured({}), false);
  assert.equal(isIosAppConfigured({ MOBILE_APPLE_TEAM_ID: " ", MOBILE_IOS_BUNDLE_ID: "" }), false);
  assert.equal(isIosAppConfigured({ MOBILE_IOS_BUNDLE_ID: "com.lancehawks.optimus" }), true);
});
