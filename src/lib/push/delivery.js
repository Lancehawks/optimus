import { normalizeNotificationPreferences } from "../notificationPreferences.js";
import { decryptSecret } from "../secretEncryption.js";
import { androidChannelFor, buildPushContent } from "./payload.js";
import {
  EXPO_RECEIPT_LIMIT,
  EXPO_SEND_LIMIT,
  expoErrorCode,
  getExpoPushReceipts,
  sendExpoPushMessages,
} from "./expoClient.js";
import { sendWebPush } from "./webPushSender.js";

// Functions take a db handle with `query(text, params)` and
// `transaction(callback)`: the app's "@/lib/db" module or a test database.
// Senders can be replaced for tests.

export const MAX_PUSH_ATTEMPTS = 5;
// A push that could not go out within this window is dropped: a reminder
// arriving an hour late is worse than none.
export const STALE_AFTER_MINUTES = 60;
const PUSH_TTL_SECONDS = 60 * 60;
const CLAIM_BATCH = 100;
const WEB_PUSH_CONCURRENCY = 10;
const RECEIPT_DELAY_MINUTES = 15;

const PERMANENT_EXPO_ERRORS = new Set(["InvalidCredentials", "MessageTooBig", "MismatchSenderId"]);
const REMINDER_TYPES = ["event_reminder", "daily_agenda"];

const DEFAULT_SENDERS = {
  expo: sendExpoPushMessages,
  expoReceipts: getExpoPushReceipts,
  web: sendWebPush,
};

// Which notification rows become pushes. Reminder rows are only created when
// the member wants them; collaboration rows always appear in-app, so their
// push has its own switch.
const PUSHABLE_SQL = `(
  n.type IN ('event_reminder', 'daily_agenda', 'push_test')
  OR (
    n.type IN ('project_invitation', 'project_invitation_accepted')
    AND COALESCE((u.preferences->'notificationPreferences'->>'collaborationPush')::boolean, TRUE)
  )
)`;

function chunk(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

function isUrgent(type) {
  return REMINDER_TYPES.includes(type) || type === "push_test";
}

// Creates a delivery row for each live subscription of each notification's
// owner. Without IDs it sweeps every recent unread notification: the safety
// net for sends a request did not finish.
export async function enqueuePushDeliveries(db, { notificationIds = null } = {}) {
  if (Array.isArray(notificationIds) && notificationIds.length === 0) return 0;
  const result = await db.query(
    `INSERT INTO push_deliveries (notification_id, subscription_id)
     SELECT n.id, s.id
     FROM notifications n
     JOIN users u ON u.id = n.user_id AND u.is_active = TRUE
     JOIN push_subscriptions s ON s.user_id = n.user_id
     JOIN sessions auth_session
       ON auth_session.id = s.session_id
      AND auth_session.user_id = s.user_id
      AND auth_session.expires_at > NOW()
     WHERE n.read_at IS NULL
       AND n.created_at >= s.created_at
       AND n.created_at > NOW() - ($2 * INTERVAL '1 minute')
       AND ($1::uuid[] IS NULL OR n.id = ANY($1::uuid[]))
       AND ${PUSHABLE_SQL}
     ON CONFLICT (notification_id, subscription_id) DO NOTHING
     RETURNING id`,
    [notificationIds, STALE_AFTER_MINUTES]
  );
  return result.rows.length;
}

async function claimDeliveries(db, limit, notificationIds) {
  return db.transaction(async (client) => {
    const claimed = await client.query(
      `WITH claimable AS (
         SELECT delivery.id
         FROM push_deliveries delivery
         WHERE (
             (delivery.status = 'pending' AND delivery.available_at <= NOW())
             OR (delivery.status = 'sending' AND delivery.locked_at < NOW() - INTERVAL '5 minutes')
           )
           AND ($2::uuid[] IS NULL OR delivery.notification_id = ANY($2::uuid[]))
         ORDER BY delivery.available_at, delivery.created_at
         FOR UPDATE SKIP LOCKED
         LIMIT $1
       )
       UPDATE push_deliveries delivery
       SET status = 'sending',
           attempts = delivery.attempts + 1,
           locked_at = NOW(),
           updated_at = NOW()
       FROM claimable
       WHERE delivery.id = claimable.id
       RETURNING delivery.id`,
      [limit, notificationIds]
    );
    if (claimed.rows.length === 0) return [];

    const details = await client.query(
      `SELECT delivery.id,
              delivery.attempts,
              delivery.subscription_id,
              subscription.channel,
              subscription.destination_ciphertext,
              n.id AS notification_id,
              n.type,
              n.title,
              n.body,
              n.metadata,
              n.entity_type,
              n.entity_id,
              n.read_at,
              (n.created_at < NOW() - ($2 * INTERVAL '1 minute')) AS is_stale,
              (COALESCE(owner.is_active, FALSE) AND auth_session.id IS NOT NULL) AS is_deliverable,
              owner.preferences->'notificationPreferences' AS notification_preferences,
              actor.full_name AS actor_name,
              project.name AS project_name
       FROM push_deliveries delivery
       JOIN push_subscriptions subscription ON subscription.id = delivery.subscription_id
       JOIN notifications n ON n.id = delivery.notification_id
       JOIN users owner ON owner.id = n.user_id
       LEFT JOIN sessions auth_session
         ON auth_session.id = subscription.session_id
        AND auth_session.expires_at > NOW()
       LEFT JOIN users actor ON actor.id = n.actor_user_id
       LEFT JOIN projects project ON project.id = n.project_id
       WHERE delivery.id = ANY($1::uuid[])
       ORDER BY delivery.created_at`,
      [claimed.rows.map((row) => row.id), STALE_AFTER_MINUTES]
    );
    return details.rows;
  });
}

async function markCancelled(db, ids, reason) {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE push_deliveries
     SET status = 'cancelled', locked_at = NULL, last_error = $2, updated_at = NOW()
     WHERE id = ANY($1::uuid[])`,
    [ids, reason]
  );
}

async function markFailed(db, ids, error) {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE push_deliveries
     SET status = 'failed', locked_at = NULL, last_error = $2, updated_at = NOW()
     WHERE id = ANY($1::uuid[])`,
    [ids, String(error).slice(0, 200)]
  );
}

// Exponential backoff from 30 seconds, capped at 10 minutes; the last allowed
// attempt fails the delivery.
async function markRetry(db, ids, error) {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE push_deliveries
     SET status = CASE WHEN attempts >= $3 THEN 'failed' ELSE 'pending' END,
         available_at = NOW() + (LEAST(30 * POWER(2, GREATEST(attempts - 1, 0)), 600) * INTERVAL '1 second'),
         locked_at = NULL,
         last_error = $2,
         updated_at = NOW()
     WHERE id = ANY($1::uuid[])`,
    [ids, String(error).slice(0, 200), MAX_PUSH_ATTEMPTS]
  );
}

async function markSent(db, entries) {
  if (entries.length === 0) return;
  await db.query(
    `UPDATE push_deliveries delivery
     SET status = 'sent',
         ticket_id = sent.ticket_id,
         receipt_check_at = CASE WHEN sent.ticket_id IS NULL THEN NULL
           ELSE NOW() + ($3 * INTERVAL '1 minute') END,
         sent_at = NOW(),
         locked_at = NULL,
         last_error = NULL,
         updated_at = NOW()
     FROM unnest($1::uuid[], $2::text[]) AS sent(id, ticket_id)
     WHERE delivery.id = sent.id`,
    [entries.map((entry) => entry.id), entries.map((entry) => entry.ticketId || null), RECEIPT_DELAY_MINUTES]
  );
}

// The device uninstalled the app or withdrew permission. Its deliveries go
// with it through the foreign key.
async function removeSubscriptions(db, subscriptionIds) {
  const ids = [...new Set(subscriptionIds)];
  if (ids.length === 0) return;
  await db.query("DELETE FROM push_subscriptions WHERE id = ANY($1::uuid[])", [ids]);
}

function prepare(delivery) {
  const preferences = normalizeNotificationPreferences(delivery.notification_preferences);
  const content = buildPushContent(delivery, { showPreviews: preferences.showPreviews });
  return { preferences, content };
}

async function sendExpoBatch(db, deliveries, senders) {
  const prepared = [];
  const unreadable = [];
  for (const delivery of deliveries) {
    let token;
    try {
      token = decryptSecret(delivery.destination_ciphertext);
    } catch {
      unreadable.push(delivery.id);
      continue;
    }
    const { preferences, content } = prepare(delivery);
    prepared.push({
      delivery,
      message: {
        to: token,
        title: content.title,
        body: content.body,
        data: content.data,
        ttl: PUSH_TTL_SECONDS,
        priority: isUrgent(delivery.type) ? "high" : "default",
        channelId: androidChannelFor(delivery.type),
        ...(preferences.soundEnabled ? { sound: "default" } : {}),
      },
    });
  }
  await markFailed(db, unreadable, "DestinationUnreadable");

  for (const batch of chunk(prepared, EXPO_SEND_LIMIT)) {
    let tickets;
    try {
      tickets = await senders.expo(batch.map((entry) => entry.message));
    } catch (error) {
      await markRetry(
        db,
        batch.map((entry) => entry.delivery.id),
        error?.status ? `ExpoHttp${error.status}` : "ExpoTransportError"
      );
      continue;
    }

    const sent = [];
    const gone = [];
    for (const [index, ticket] of tickets.entries()) {
      const { delivery } = batch[index];
      if (ticket?.status === "ok" && ticket.id) {
        sent.push({ id: delivery.id, ticketId: String(ticket.id) });
        continue;
      }
      const code = expoErrorCode(ticket);
      if (code === "DeviceNotRegistered") gone.push(delivery.subscription_id);
      else if (PERMANENT_EXPO_ERRORS.has(code)) await markFailed(db, [delivery.id], code);
      else await markRetry(db, [delivery.id], code);
    }
    await markSent(db, sent);
    await removeSubscriptions(db, gone);
  }
}

async function sendWebBatch(db, deliveries, senders) {
  for (const batch of chunk(deliveries, WEB_PUSH_CONCURRENCY)) {
    const results = await Promise.all(
      batch.map(async (delivery) => {
        let subscription;
        try {
          subscription = JSON.parse(decryptSecret(delivery.destination_ciphertext));
        } catch {
          return { delivery, outcome: "failed", error: "DestinationUnreadable" };
        }
        const { preferences, content } = prepare(delivery);
        try {
          const result = await senders.web(
            subscription,
            { ...content, silent: !preferences.soundEnabled },
            { ttlSeconds: PUSH_TTL_SECONDS, urgency: isUrgent(delivery.type) ? "high" : "normal" }
          );
          return { delivery, ...result };
        } catch {
          return { delivery, outcome: "retry", error: "WebPushTransportError" };
        }
      })
    );

    await markSent(db, results.filter((result) => result.outcome === "sent").map((result) => ({ id: result.delivery.id })));
    await removeSubscriptions(
      db,
      results.filter((result) => result.outcome === "gone").map((result) => result.delivery.subscription_id)
    );
    for (const result of results) {
      if (result.outcome === "failed") await markFailed(db, [result.delivery.id], result.error);
      if (result.outcome === "retry") await markRetry(db, [result.delivery.id], result.error);
    }
  }
}

// Sends every due delivery (optionally only those for some notifications)
// until the queue is empty or the deadline passes. Returns how many rows it
// claimed.
export async function dispatchPushDeliveries(
  db,
  { notificationIds = null, deadline = Date.now() + 25_000, senders = DEFAULT_SENDERS } = {}
) {
  let processed = 0;
  while (Date.now() < deadline) {
    const deliveries = await claimDeliveries(db, CLAIM_BATCH, notificationIds);
    if (deliveries.length === 0) break;
    processed += deliveries.length;

    const skipped = deliveries.filter((delivery) => delivery.read_at || !delivery.is_deliverable || delivery.is_stale);
    await markCancelled(db, skipped.map((delivery) => delivery.id), "Read, stale, or device signed out");
    const live = deliveries.filter((delivery) => !skipped.includes(delivery));

    await sendExpoBatch(db, live.filter((delivery) => delivery.channel === "expo"), senders);
    await sendWebBatch(db, live.filter((delivery) => delivery.channel === "web"), senders);

    if (deliveries.length < CLAIM_BATCH) break;
  }
  return processed;
}

// Expo reports what really happened (for example an uninstall) in a receipt
// some minutes after the send.
export async function processExpoReceipts(db, { senders = DEFAULT_SENDERS } = {}) {
  const due = await db.query(
    `SELECT id, ticket_id, subscription_id, (sent_at < NOW() - INTERVAL '1 day') AS expired
     FROM push_deliveries
     WHERE status = 'sent' AND ticket_id IS NOT NULL AND receipt_check_at <= NOW()
     ORDER BY receipt_check_at
     LIMIT $1`,
    [EXPO_RECEIPT_LIMIT]
  );
  if (due.rows.length === 0) return 0;

  const receipts = await senders.expoReceipts(due.rows.map((row) => row.ticket_id));
  const delivered = [];
  const gone = [];
  const later = [];
  const abandoned = [];
  for (const row of due.rows) {
    const receipt = receipts[row.ticket_id];
    if (!receipt) (row.expired ? abandoned : later).push(row.id);
    else if (receipt.status === "ok") delivered.push(row.id);
    else if (expoErrorCode(receipt) === "DeviceNotRegistered") gone.push(row.subscription_id);
    else await markFailed(db, [row.id], expoErrorCode(receipt));
  }

  if (delivered.length > 0) {
    await db.query(
      `UPDATE push_deliveries SET status = 'delivered', receipt_check_at = NULL, updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [delivered]
    );
  }
  if (later.length > 0) {
    await db.query(
      `UPDATE push_deliveries SET receipt_check_at = NOW() + ($2 * INTERVAL '1 minute'), updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [later, RECEIPT_DELAY_MINUTES]
    );
  }
  if (abandoned.length > 0) {
    await db.query(
      "UPDATE push_deliveries SET receipt_check_at = NULL, updated_at = NOW() WHERE id = ANY($1::uuid[])",
      [abandoned]
    );
  }
  await removeSubscriptions(db, gone);
  return due.rows.length;
}

export async function cleanupPushRecords(db) {
  await db.query("DELETE FROM push_deliveries WHERE created_at < NOW() - INTERVAL '14 days'");
  await db.query(
    `DELETE FROM notifications
     WHERE type = ANY($1::text[])
       AND created_at < NOW() - INTERVAL '30 days'`,
    [[...REMINDER_TYPES, "push_test"]]
  );
}
