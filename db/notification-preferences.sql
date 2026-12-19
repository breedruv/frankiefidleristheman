-- Per-member notification settings (tasks/notification-center.md). Run in the Supabase SQL editor; safe to run again.
-- The ntfy topic is secret (anyone who knows it can read the member's notifications): server only, no public policy.
CREATE TABLE IF NOT EXISTS notification_preferences (
  member_name TEXT PRIMARY KEY CHECK (member_name IN ('Andrew', 'Sam')),
  ntfy_topic TEXT CHECK (ntfy_topic IS NULL OR ntfy_topic ~ '^[A-Za-z0-9_-]{16,64}$'),
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  quiet_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  quiet_start TEXT NOT NULL DEFAULT '22:00' CHECK (quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_end TEXT NOT NULL DEFAULT '07:00' CHECK (quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  categories JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_preferences_server_only ON notification_preferences;
CREATE POLICY notification_preferences_server_only ON notification_preferences
  FOR ALL TO service_role USING (true) WITH CHECK (true);
GRANT ALL ON notification_preferences TO service_role;
REVOKE ALL ON notification_preferences FROM anon, authenticated; -- Supabase grants these by default; the topic is secret
