import { query, transaction } from "@/lib/db";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
} from "@/lib/notificationPreferences";

export async function getNotificationPreferences(userId) {
  if (!userId) return normalizeNotificationPreferences();

  const result = await query(
    "SELECT preferences FROM users WHERE id = $1",
    [userId]
  );

  return normalizeNotificationPreferences(
    result.rows[0]?.preferences?.notificationPreferences
  );
}

// Merges the given settings into the stored ones, so a client can change a
// single setting without knowing (or overwriting) the rest.
export async function updateNotificationPreferences(userId, preferences) {
  const source = preferences && typeof preferences === "object" ? preferences : {};
  const changes = Object.fromEntries(
    Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)
      .filter((key) => source[key] !== undefined)
      .map((key) => [key, source[key]])
  );

  return transaction(async (client) => {
    const current = await client.query(
      "SELECT preferences->'notificationPreferences' AS value FROM users WHERE id = $1 FOR UPDATE",
      [userId]
    );
    const normalized = normalizeNotificationPreferences({
      ...normalizeNotificationPreferences(current.rows[0]?.value),
      ...changes,
    });

    const result = await client.query(
      `UPDATE users
       SET preferences = jsonb_set(
         COALESCE(preferences, '{}'::jsonb),
         '{notificationPreferences}',
         $2::jsonb,
         true
       )
       WHERE id = $1
       RETURNING preferences`,
      [userId, JSON.stringify(normalized)]
    );

    return normalizeNotificationPreferences(
      result.rows[0]?.preferences?.notificationPreferences
    );
  });
}
