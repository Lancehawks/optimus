import crypto from "node:crypto";
import { encryptSecret } from "../secretEncryption.js";
import { hashSessionToken } from "../sessionTokens.js";
import { pushDestinationIdentity } from "./validation.js";

// Functions take a db handle with `query(text, params)` and, where they need
// one, `transaction(callback)` — the app's "@/lib/db" module or a test database.

export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 20;

export class PushSubscriptionConflictError extends Error {
  constructor() {
    super("This device is registered for push by another signed-in account");
    this.name = "PushSubscriptionConflictError";
  }
}

export class PushSubscriptionLimitError extends Error {
  constructor() {
    super(`A maximum of ${MAX_PUSH_SUBSCRIPTIONS_PER_USER} devices can receive push notifications`);
    this.name = "PushSubscriptionLimitError";
  }
}

function presentSubscription(row) {
  return {
    id: row.id,
    channel: row.channel,
    platform: row.platform,
    installationId: row.installation_id,
    deviceName: row.device_name,
    appVersion: row.app_version,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

export function hashPushDestination(channel, destination) {
  return crypto.createHash("sha256").update(pushDestinationIdentity(channel, destination)).digest("hex");
}

// Registers (or refreshes) the calling installation and binds it to the
// session behind `sessionToken`. Returns null when that is not a live session
// of `userId`.
export async function registerPushSubscription(db, userId, sessionToken, registration) {
  const destinationHash = hashPushDestination(registration.channel, registration.destination);
  const destinationCiphertext = encryptSecret(registration.destination);

  return db.transaction(async (client) => {
    const owner = await client.query(
      `SELECT auth_session.id AS session_id
       FROM users account
       JOIN sessions auth_session ON auth_session.user_id = account.id
       WHERE account.id = $1
         AND account.is_active = TRUE
         AND auth_session.token_hash = $2
         AND auth_session.expires_at > NOW()
       FOR UPDATE OF auth_session`,
      [userId, hashSessionToken(sessionToken)]
    );
    const sessionId = owner.rows[0]?.session_id;
    if (!sessionId) return null;

    // Registrations whose session has expired can never deliver again; clear
    // them so this device (or this destination) can register afresh.
    await client.query(
      `DELETE FROM push_subscriptions subscription
       USING sessions auth_session
       WHERE subscription.session_id = auth_session.id
         AND auth_session.expires_at <= NOW()
         AND (subscription.user_id = $1 OR subscription.destination_hash = $2)`,
      [userId, destinationHash]
    );

    const holder = (await client.query(
      `SELECT id, user_id, installation_id
       FROM push_subscriptions
       WHERE destination_hash = $1
       FOR UPDATE`,
      [destinationHash]
    )).rows[0];
    if (holder && holder.user_id !== userId) {
      throw new PushSubscriptionConflictError();
    }
    // The same member re-registered this destination under a new
    // installation ID (for example after clearing site data).
    if (holder && holder.installation_id !== registration.installationId) {
      await client.query("DELETE FROM push_subscriptions WHERE id = $1", [holder.id]);
    }

    const existing = await client.query(
      "SELECT id FROM push_subscriptions WHERE user_id = $1 AND installation_id = $2 FOR UPDATE",
      [userId, registration.installationId]
    );
    if (!existing.rows[0]) {
      const count = await client.query(
        "SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1",
        [userId]
      );
      if (Number(count.rows[0]?.count) >= MAX_PUSH_SUBSCRIPTIONS_PER_USER) {
        throw new PushSubscriptionLimitError();
      }
    }

    const result = await client.query(
      `INSERT INTO push_subscriptions
         (user_id, session_id, channel, platform, installation_id,
          destination_hash, destination_ciphertext, device_name, app_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, installation_id) DO UPDATE
       SET session_id = EXCLUDED.session_id,
           channel = EXCLUDED.channel,
           platform = EXCLUDED.platform,
           destination_hash = EXCLUDED.destination_hash,
           destination_ciphertext = EXCLUDED.destination_ciphertext,
           device_name = EXCLUDED.device_name,
           app_version = EXCLUDED.app_version,
           last_seen_at = NOW(),
           updated_at = NOW()
       RETURNING id, channel, platform, installation_id, device_name, app_version,
                 last_seen_at, created_at`,
      [
        userId,
        sessionId,
        registration.channel,
        registration.platform,
        registration.installationId,
        destinationHash,
        destinationCiphertext,
        registration.deviceName,
        registration.appVersion,
      ]
    );
    return presentSubscription(result.rows[0]);
  });
}

export async function unregisterPushSubscription(db, userId, installationId) {
  const result = await db.query(
    "DELETE FROM push_subscriptions WHERE user_id = $1 AND installation_id = $2 RETURNING id",
    [userId, installationId]
  );
  return Boolean(result.rows[0]);
}

// The installation's registration, if its session is still live.
export async function findPushSubscription(db, userId, installationId) {
  const result = await db.query(
    `SELECT subscription.id, subscription.channel, subscription.platform, subscription.installation_id,
            subscription.device_name, subscription.app_version,
            subscription.last_seen_at, subscription.created_at
     FROM push_subscriptions subscription
     JOIN sessions auth_session
       ON auth_session.id = subscription.session_id
      AND auth_session.expires_at > NOW()
     WHERE subscription.user_id = $1 AND subscription.installation_id = $2`,
    [userId, installationId]
  );
  return result.rows[0] ? presentSubscription(result.rows[0]) : null;
}
