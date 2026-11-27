-- Push delivery to the Android app (through Expo's push service) and to
-- browsers and installed web apps (through Web Push), plus the time-based
-- reminders that use it.
--
-- A subscription belongs to the exact session that registered it: signing out
-- or revoking that session deletes the subscription, so a device that is no
-- longer signed in never receives pushes. Destinations (Expo tokens, Web Push
-- endpoints and keys) are stored encrypted, with a hash for uniqueness.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'sessions_id_user_unique'
      AND conrelid = 'sessions'::regclass
  ) THEN
    ALTER TABLE sessions
      ADD CONSTRAINT sessions_id_user_unique UNIQUE (id, user_id);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id UUID NOT NULL,
    channel VARCHAR(10) NOT NULL CHECK (channel IN ('expo', 'web')),
    platform VARCHAR(10) NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
    installation_id VARCHAR(128) NOT NULL,
    destination_hash VARCHAR(64) NOT NULL,
    destination_ciphertext TEXT NOT NULL,
    device_name VARCHAR(120),
    app_version VARCHAR(50),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT push_subscriptions_destination_encrypted
        CHECK (destination_ciphertext LIKE 'enc:v1:%'),
    CONSTRAINT push_subscriptions_destination_hash_length
        CHECK (char_length(destination_hash) = 64),
    CONSTRAINT push_subscriptions_installation_length
        CHECK (char_length(installation_id) BETWEEN 8 AND 128),
    CONSTRAINT push_subscriptions_destination_unique UNIQUE (destination_hash),
    CONSTRAINT push_subscriptions_installation_unique UNIQUE (user_id, installation_id),
    CONSTRAINT push_subscriptions_session_owner_fk
        FOREIGN KEY (session_id, user_id)
        REFERENCES sessions(id, user_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
    ON push_subscriptions(user_id);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_session
    ON push_subscriptions(session_id);

-- One row per notification per subscription. The job claims due rows with
-- SKIP LOCKED, so a request-time send and the cron job never send twice.
CREATE TABLE IF NOT EXISTS push_deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    subscription_id UUID NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
    status VARCHAR(12) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sending', 'sent', 'delivered', 'failed', 'cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_at TIMESTAMPTZ,
    ticket_id TEXT,
    receipt_check_at TIMESTAMPTZ,
    last_error VARCHAR(200),
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT push_deliveries_notification_subscription_unique
        UNIQUE (notification_id, subscription_id)
);

CREATE INDEX IF NOT EXISTS idx_push_deliveries_due
    ON push_deliveries(available_at)
    WHERE status IN ('pending', 'sending');

CREATE INDEX IF NOT EXISTS idx_push_deliveries_receipts
    ON push_deliveries(receipt_check_at)
    WHERE status = 'sent' AND ticket_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_deliveries_subscription
    ON push_deliveries(subscription_id);

CREATE INDEX IF NOT EXISTS idx_push_deliveries_created
    ON push_deliveries(created_at);

-- Reminders are generated every minute; the key makes each one exactly-once
-- per user (an event occurrence at a given start time, one agenda per day).
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_dedupe
    ON notifications(user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

COMMIT;
