-- dyar_migration: 001_auth_foundation
-- Additive identity, RBAC, sessions, audit. Does not drop or truncate existing tables.

DO $$
BEGIN
  IF to_regclass('public.dyar_schema_migrations') IS NULL THEN
    CREATE TABLE public.dyar_schema_migrations (
      version text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now(),
      applied_by text NOT NULL DEFAULT current_user
    );
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'dyar_schema_migrations' AND column_name = 'checksum'
        AND data_type = 'text'
    ) THEN
      RAISE EXCEPTION 'dyar_schema_migrations exists with incompatible columns';
    END IF;
  END IF;
END $$;

-- Legacy tables are owned by postgres; dyar_api cannot ALTER them.
-- UUID mapping for existing rows lives on new tables (users.app_account_id).

CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  ar_name text NOT NULL,
  en_name text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_account_id bigint UNIQUE REFERENCES public.app_accounts(id),
  username text NOT NULL UNIQUE,
  email text,
  password_hash text NOT NULL,
  ar_name text NOT NULL,
  en_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  department_id uuid REFERENCES public.departments(id),
  is_active boolean NOT NULL DEFAULT true,
  is_root boolean NOT NULL DEFAULT false,
  is_synthetic boolean NOT NULL DEFAULT false,
  login_enabled boolean NOT NULL DEFAULT false,
  must_reset_password boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id),
  updated_by_user_id uuid REFERENCES public.users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx
  ON public.users (lower(email))
  WHERE email IS NOT NULL AND email <> '';

CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  ar_name text NOT NULL,
  en_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  module text NOT NULL,
  action text NOT NULL,
  ar_name text NOT NULL,
  en_name text NOT NULL,
  is_sensitive boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS permissions_module_idx ON public.permissions (module);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  role_id uuid NOT NULL REFERENCES public.roles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id),
  UNIQUE (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id uuid NOT NULL REFERENCES public.roles(id),
  permission_id uuid NOT NULL REFERENCES public.permissions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id),
  UNIQUE (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  permission_id uuid NOT NULL REFERENCES public.permissions(id),
  effect text NOT NULL CHECK (effect IN ('grant', 'deny')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id),
  UNIQUE (user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_access_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  scope_type text NOT NULL CHECK (scope_type IN (
    'all_resources',
    'assigned_projects',
    'selected_projects',
    'all_warehouses',
    'selected_warehouses',
    'own_department',
    'selected_departments'
  )),
  resource_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id)
);

CREATE INDEX IF NOT EXISTS user_access_scopes_user_idx ON public.user_access_scopes (user_id, scope_type);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON public.user_sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES public.users(id)
);

CREATE TABLE IF NOT EXISTS public.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES public.users(id),
  action text NOT NULL,
  module text,
  entity_type text,
  entity_id text,
  request_id text,
  project_id uuid,
  warehouse_id uuid,
  result text NOT NULL DEFAULT 'success',
  failure_reason text,
  redacted_changes jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_actor_idx ON public.audit_events (actor_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_entity_idx ON public.audit_events (entity_type, entity_id);

CREATE OR REPLACE FUNCTION public.audit_events_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$fn$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_events_no_update') THEN
    CREATE TRIGGER audit_events_no_update
      BEFORE UPDATE OR DELETE ON public.audit_events
      FOR EACH ROW EXECUTE FUNCTION public.audit_events_immutable();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.protect_last_root_user()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
DECLARE
  remaining integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_root AND OLD.is_active THEN
      SELECT count(*) INTO remaining
      FROM public.users
      WHERE is_root AND is_active AND is_synthetic = false AND id <> OLD.id;
      IF remaining < 1 THEN
        RAISE EXCEPTION 'Cannot delete the last active root administrator';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.is_root AND OLD.is_active AND (NEW.is_active = false OR NEW.is_root = false) THEN
    SELECT count(*) INTO remaining
    FROM public.users
    WHERE is_root AND is_active AND is_synthetic = false AND id <> OLD.id;
    IF remaining < 1 THEN
      RAISE EXCEPTION 'Cannot remove the last active root administrator';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'users_protect_last_root') THEN
    CREATE TRIGGER users_protect_last_root
      BEFORE UPDATE OR DELETE ON public.users
      FOR EACH ROW EXECUTE FUNCTION public.protect_last_root_user();
  END IF;
END $$;

INSERT INTO public.departments (code, ar_name, en_name, is_system)
VALUES
  ('eng', 'الهندسة', 'Engineering', true),
  ('fin', 'المالية', 'Finance', true),
  ('sales', 'المبيعات', 'Sales', true),
  ('admin', 'الإدارة', 'Administration', true),
  ('tech', 'المكتب الفني', 'Technical Office', true),
  ('qc', 'مراقبة الجودة', 'Quality Control', true),
  ('procurement', 'المشتريات', 'Procurement', true),
  ('warehouse', 'المخازن', 'Warehouse', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.roles (code, ar_name, en_name, description, is_system)
VALUES
  ('system_root', 'مدير النظام الجذري', 'Root Administrator', 'Protected root administrator. Do not use role-name checks in application code; permissions are assigned explicitly.', true),
  ('ceo', 'الرئيس التنفيذي', 'CEO', 'Seeded from prototype; permissions are data-driven.', false),
  ('superadmin', 'الحساب الرئيسي', 'Main Account', 'Seeded from prototype; permissions are data-driven.', false),
  ('sales_mgr', 'مدير المبيعات', 'Sales Manager', 'Seeded from prototype.', false),
  ('tech_mgr', 'مدير المكتب الفني', 'Technical Office Manager', 'Seeded from prototype.', false),
  ('qc_mgr', 'مدير مراقبة الجودة', 'QC Manager', 'Seeded from prototype.', false),
  ('pm', 'مدير مشروع', 'Project Manager', 'Seeded from prototype.', false),
  ('site_eng', 'مهندس موقع', 'Site Engineer', 'Seeded from prototype.', false),
  ('finance_mgr', 'المدير المالي', 'Finance Manager', 'Seeded from prototype; financial permissions remain restricted until granted.', false)
ON CONFLICT (code) DO NOTHING;
