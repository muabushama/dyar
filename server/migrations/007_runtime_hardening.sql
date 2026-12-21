-- dyar_migration: 007_runtime_hardening
-- Least-privilege runtime role, revoke schema CREATE, reporting indexes.
-- Password for dyar_runtime is set by the migrator, never stored in SQL.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dyar_runtime') THEN
    CREATE ROLE dyar_runtime NOINHERIT LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM dyar_api;
REVOKE CREATE ON SCHEMA public FROM dyar_runtime;
GRANT USAGE ON SCHEMA public TO dyar_runtime;

DO $$
BEGIN
  EXECUTE 'GRANT CONNECT ON DATABASE postgres TO dyar_runtime';
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

CREATE INDEX IF NOT EXISTS projects_status_deadline_idx ON public.projects (status, deadline);
CREATE INDEX IF NOT EXISTS leads_status_follow_up_idx ON public.leads (status, follow_up);
CREATE INDEX IF NOT EXISTS audit_events_occurred_idx ON public.audit_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS user_sessions_active_idx
  ON public.user_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS stock_locations_type_idx ON public.stock_locations (location_type, status);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications (is_read, created_at);
