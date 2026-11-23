import { addDateDays, dateKey, resolveTimeZone, zonedInputToDate, zonedParts } from "../calendarTime.js";
import { normalizeNotificationPreferences } from "../notificationPreferences.js";

// Functions take a db handle with `query(text, params)` and `listEvents(userId,
// rangeStart, rangeEnd)`, which returns the open events the member can see in
// that range with recurrences expanded (see eventSource.js).

// The job runs every minute. An event that started within this window still
// gets its reminder, so a late or skipped run does not lose it.
const START_GRACE_MS = 2 * 60_000;
// The morning agenda goes out at the chosen time, or within this many minutes
// after it if the job was late — never in the evening.
const AGENDA_WINDOW_MINUTES = 180;
const CLOSED_STATUSES = new Set(["done", "missed", "cancelled"]);

function formatClock(value, timeZone) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function masterEventId(event) {
  return event._masterEventId || event.id;
}

function isOpen(event) {
  return !CLOSED_STATUSES.has(event.status || "scheduled");
}

export function describeEventReminder(event, { now, timeZone }) {
  const start = new Date(event.start_time);
  const minutes = Math.round((start.getTime() - now.getTime()) / 60_000);
  const when = minutes <= 0 ? "Starting now" : `In ${minutes} min`;
  const span = `${formatClock(event.start_time, timeZone)} – ${formatClock(event.end_time, timeZone)}`;
  const details = [when, span];
  if (event.location) details.push(event.location);
  if (event.project_name && event.project_id) details.push(event.project_name);
  return {
    title: event.title || "Event",
    body: details.join(" · "),
  };
}

// Inserts one reminder per (member, event occurrence start). The dedupe key
// includes the start time, so a moved event is reminded again at its new time.
async function insertReminder(db, { userId, type, entityType, entityId, title, body, metadata, dedupeKey }) {
  const result = await db.query(
    `INSERT INTO notifications
       (user_id, type, entity_type, entity_id, title, body, metadata, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [userId, type, entityType, entityId, title, body, JSON.stringify(metadata), dedupeKey]
  );
  return result.rows[0]?.id || null;
}

export async function createEventRemindersForUser({ db, listEvents }, user, now = new Date()) {
  const preferences = normalizeNotificationPreferences(user.notification_preferences);
  if (!preferences.eventReminders) return [];
  const timeZone = resolveTimeZone(user.timezone);

  const rangeStart = new Date(now.getTime() - START_GRACE_MS);
  const rangeEnd = new Date(now.getTime() + preferences.reminderLeadMinutes * 60_000 + 1000);
  const events = (await listEvents(user.id, rangeStart, rangeEnd)).filter((event) => {
    if (event.all_day || !isOpen(event)) return false;
    const start = new Date(event.start_time).getTime();
    if (start <= rangeStart.getTime() || start > rangeEnd.getTime()) return false;
    // Teammates' focus and time blocks in a shared project are theirs alone.
    return event.user_id === user.id || (event.event_type || "event") === "event";
  });

  const created = [];
  for (const event of events) {
    const startIso = new Date(event.start_time).toISOString();
    const { title, body } = describeEventReminder(event, { now, timeZone });
    const id = await insertReminder(db, {
      userId: user.id,
      type: "event_reminder",
      entityType: "event",
      entityId: masterEventId(event),
      title,
      body,
      metadata: {
        href: `/calendar?date=${dateKey(event.start_time, timeZone)}`,
        start_time: startIso,
        event_id: String(event.id),
      },
      dedupeKey: `event:${masterEventId(event)}:${startIso}`,
    });
    if (id) created.push(id);
  }
  return created;
}

function minutesOfDay(clock) {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isAgendaDue(preferences, local) {
  const target = minutesOfDay(preferences.dailyAgendaTime);
  const current = Number(local.hour) * 60 + Number(local.minute);
  return current >= target && current < target + AGENDA_WINDOW_MINUTES;
}

export function describeAgenda({ dueToday, overdue, events, firstEvent, timeZone }) {
  const parts = [];
  if (dueToday > 0) parts.push(`${dueToday} ${dueToday === 1 ? "task" : "tasks"} due`);
  if (overdue > 0) parts.push(`${overdue} overdue`);
  if (events > 0) parts.push(`${events} ${events === 1 ? "event" : "events"}`);
  let body = parts.join(" · ");
  if (firstEvent) {
    body += `. First up: ${firstEvent.title || "Event"} at ${formatClock(firstEvent.start_time, timeZone)}`;
  }
  return { title: "Your day", body };
}

export async function createDailyAgendaForUser({ db, listEvents }, user, now = new Date()) {
  const preferences = normalizeNotificationPreferences(user.notification_preferences);
  if (!preferences.dailyAgenda) return [];
  const timeZone = resolveTimeZone(user.timezone);
  const local = zonedParts(now, timeZone);
  if (!isAgendaDue(preferences, local)) return [];

  const today = `${local.year}-${local.month}-${local.day}`;
  const dedupeKey = `agenda:${today}`;
  const existing = await db.query(
    "SELECT 1 FROM notifications WHERE user_id = $1 AND dedupe_key = $2",
    [user.id, dedupeKey]
  );
  if (existing.rows.length > 0) return [];

  // Due dates are calendar dates; compare them the way the Tasks page does.
  const tasks = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE t.due_date >= $2::date AND t.due_date < ($2::date + 1))::int AS due_today,
       COUNT(*) FILTER (WHERE t.due_date < $2::date)::int AS overdue
     FROM tasks t
     WHERE t.user_id = $1
       AND t.parent_task_id IS NULL
       AND t.status <> 'done'
       AND COALESCE(t.is_archived, FALSE) = FALSE
       AND t.due_date IS NOT NULL
       AND t.due_date < ($2::date + 1)`,
    [user.id, today]
  );

  const dayStart = zonedInputToDate(`${today}T00:00`, timeZone);
  const dayEnd = zonedInputToDate(`${addDateDays(today, 1)}T00:00`, timeZone);
  const events = (await listEvents(user.id, dayStart, dayEnd)).filter(isOpen);
  const timed = events
    .filter((event) => !event.all_day && new Date(event.start_time) >= now)
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

  const dueToday = tasks.rows[0]?.due_today || 0;
  const overdue = tasks.rows[0]?.overdue || 0;
  if (dueToday + overdue + events.length === 0) return [];

  const { title, body } = describeAgenda({
    dueToday,
    overdue,
    events: events.length,
    firstEvent: timed[0] || null,
    timeZone,
  });
  const id = await insertReminder(db, {
    userId: user.id,
    type: "daily_agenda",
    entityType: null,
    entityId: null,
    title,
    body,
    metadata: { href: "/dashboard", date: today },
    dedupeKey,
  });
  return id ? [id] : [];
}

export async function listReminderRecipients(db) {
  const result = await db.query(
    `SELECT id, timezone, preferences->'notificationPreferences' AS notification_preferences
     FROM users
     WHERE is_active = TRUE
     ORDER BY id`
  );
  return result.rows;
}

// One pass for every member. A failure for one member is reported and does
// not stop the others.
export async function generateReminders(sources, now = new Date(), { onError } = {}) {
  const users = await listReminderRecipients(sources.db);
  const created = [];
  for (const user of users) {
    try {
      created.push(...(await createEventRemindersForUser(sources, user, now)));
      created.push(...(await createDailyAgendaForUser(sources, user, now)));
    } catch (error) {
      onError?.(error, user.id);
    }
  }
  return created;
}
