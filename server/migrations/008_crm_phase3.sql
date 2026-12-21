-- dyar_migration: 008_crm_phase3
-- Additive CRM wiring. Inspected 2026-12-22 on jhifebtucmakeugwophu:
-- versions 000-007 only; 101 tables; 0 customers/leads/units/campaigns/projects;
-- first_conversion_lead_id uuid all null; customer_status_history.lead_id unused.
-- Engineering must not reuse 008. Coordinate later numbers from 009.

INSERT INTO public.id_counters (entity, last_value, prefix, pad_width) VALUES
  ('customers', 0, 'CUS-', 4),
  ('campaigns', 0, 'CMP-', 3),
  ('units', 0, 'UNT-', 3)
ON CONFLICT (entity) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.crm_lookup_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  code text NOT NULL,
  ar_name text NOT NULL,
  en_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category, code)
);

INSERT INTO public.crm_lookup_values (category, code, ar_name, en_name, sort_order) VALUES
  ('acquisition_source', 'organic', 'عضوي', 'Organic', 10),
  ('acquisition_source', 'referral', 'إحالة', 'Referral', 20),
  ('acquisition_source', 'direct', 'مباشر', 'Direct', 30),
  ('acquisition_source', 'campaign', 'حملة إعلانية', 'Campaign', 40),
  ('acquisition_source', 'other', 'أخرى', 'Other', 50)
ON CONFLICT (category, code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.customer_phones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  phone text NOT NULL,
  phone_normalized text NOT NULL,
  label text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_phones_normalized_idx ON public.customer_phones (phone_normalized);
CREATE INDEX IF NOT EXISTS customer_phones_customer_idx ON public.customer_phones (customer_id);

CREATE TABLE IF NOT EXISTS public.customer_merge_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  winner_customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  loser_customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lead_conversion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id bigint NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id)
);
CREATE INDEX IF NOT EXISTS lead_conversion_events_occurred_idx ON public.lead_conversion_events (occurred_at);
CREATE INDEX IF NOT EXISTS lead_conversion_events_customer_idx ON public.lead_conversion_events (customer_id);

CREATE TABLE IF NOT EXISTS public.lead_follow_up_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follow_up_id bigint NOT NULL REFERENCES public.lead_follow_ups(id) ON DELETE RESTRICT,
  lead_id bigint NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  old_status text,
  new_status text NOT NULL,
  old_scheduled_for date,
  new_scheduled_for date,
  notes text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lead_follow_up_events_follow_idx ON public.lead_follow_up_events (follow_up_id, occurred_at);

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS merged_into_id uuid REFERENCES public.customers(id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customers'
      AND column_name = 'first_conversion_lead_id' AND data_type = 'uuid'
  ) THEN
    IF EXISTS (SELECT 1 FROM public.customers WHERE first_conversion_lead_id IS NOT NULL) THEN
      RAISE EXCEPTION 'customers.first_conversion_lead_id has non-null uuid values; refusing type change';
    END IF;
    ALTER TABLE public.customers DROP COLUMN first_conversion_lead_id;
    ALTER TABLE public.customers
      ADD COLUMN first_conversion_lead_id bigint UNIQUE REFERENCES public.leads(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS customers_assigned_idx ON public.customers (assigned_user_id);
CREATE INDEX IF NOT EXISTS customers_source_idx ON public.customers (source);
CREATE INDEX IF NOT EXISTS customers_archived_idx ON public.customers (archived_at);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_status_history'
      AND column_name = 'lead_id' AND data_type = 'uuid'
  ) THEN
    IF EXISTS (SELECT 1 FROM public.customer_status_history WHERE lead_id IS NOT NULL) THEN
      RAISE EXCEPTION 'customer_status_history.lead_id has non-null uuid values; refusing type change';
    END IF;
    ALTER TABLE public.customer_status_history DROP COLUMN lead_id;
    ALTER TABLE public.customer_status_history
      ADD COLUMN lead_id bigint REFERENCES public.leads(id);
  END IF;
END $$;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id),
  ADD COLUMN IF NOT EXISTS unit_id uuid REFERENCES public.units(id),
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.ad_campaigns(id),
  ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS lost_reason text,
  ADD COLUMN IF NOT EXISTS converted_at timestamptz,
  ADD COLUMN IF NOT EXISTS converted_project_id bigint REFERENCES public.projects(id),
  ADD COLUMN IF NOT EXISTS phone_normalized text,
  ADD COLUMN IF NOT EXISTS preliminary_project_id bigint REFERENCES public.projects(id);

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_status_check;
ALTER TABLE public.leads
  ADD CONSTRAINT leads_status_check
  CHECK (status = ANY (ARRAY['new','visit','drawings','negotiation','lost','contracted']));

CREATE INDEX IF NOT EXISTS leads_customer_idx ON public.leads (customer_id);
CREATE INDEX IF NOT EXISTS leads_campaign_idx ON public.leads (campaign_id);
CREATE INDEX IF NOT EXISTS leads_assigned_idx ON public.leads (assigned_user_id);
CREATE INDEX IF NOT EXISTS leads_phone_normalized_idx ON public.leads (phone_normalized);
CREATE INDEX IF NOT EXISTS leads_source_idx ON public.leads (source);

ALTER TABLE public.lead_status_history
  ADD COLUMN IF NOT EXISTS lead_id bigint REFERENCES public.leads(id);

CREATE INDEX IF NOT EXISTS lead_status_history_lead_idx ON public.lead_status_history (lead_id, occurred_at);

ALTER TABLE public.lead_follow_ups
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_reason text,
  ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES public.users(id);

ALTER TABLE public.lead_follow_ups DROP CONSTRAINT IF EXISTS lead_follow_ups_status_check;
ALTER TABLE public.lead_follow_ups
  ADD CONSTRAINT lead_follow_ups_status_check
  CHECK (status = ANY (ARRAY['scheduled','completed','cancelled']));

CREATE INDEX IF NOT EXISTS lead_follow_ups_status_date_idx ON public.lead_follow_ups (status, follow_date);

ALTER TABLE public.units
  ADD COLUMN IF NOT EXISTS survey_notes text,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS units_type_idx ON public.units (unit_type);
CREATE INDEX IF NOT EXISTS units_area_idx ON public.units (area_name);
CREATE INDEX IF NOT EXISTS units_area_m2_idx ON public.units (area_m2);
CREATE INDEX IF NOT EXISTS units_finishing_idx ON public.units (finishing_status);

ALTER TABLE public.ad_campaigns
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS budget_amount numeric(20,4),
  ADD COLUMN IF NOT EXISTS actual_spend numeric(20,4),
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ad_campaigns_code_key'
  ) THEN
    UPDATE public.ad_campaigns SET code = 'CMP-' || substr(id::text, 1, 8) WHERE code IS NULL;
    ALTER TABLE public.ad_campaigns ALTER COLUMN code SET NOT NULL;
    ALTER TABLE public.ad_campaigns ADD CONSTRAINT ad_campaigns_code_key UNIQUE (code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ad_campaigns_owner_idx ON public.ad_campaigns (owner_user_id);
CREATE INDEX IF NOT EXISTS ad_campaigns_status_dates_idx ON public.ad_campaigns (status, starts_on, ends_on);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS unit_id uuid REFERENCES public.units(id),
  ADD COLUMN IF NOT EXISTS lead_id bigint REFERENCES public.leads(id),
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id),
  ADD COLUMN IF NOT EXISTS manager_user_id uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS commercial_status text;

UPDATE public.projects SET commercial_status = 'contracted' WHERE commercial_status IS NULL;
ALTER TABLE public.projects ALTER COLUMN commercial_status SET DEFAULT 'preliminary';
ALTER TABLE public.projects ALTER COLUMN commercial_status SET NOT NULL;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_commercial_status_check;
ALTER TABLE public.projects
  ADD CONSTRAINT projects_commercial_status_check
  CHECK (commercial_status = ANY (ARRAY['preliminary','contracted']));

ALTER TABLE public.projects ALTER COLUMN contract DROP NOT NULL;
ALTER TABLE public.projects ALTER COLUMN cost DROP NOT NULL;
ALTER TABLE public.projects ALTER COLUMN profit DROP NOT NULL;
ALTER TABLE public.projects ALTER COLUMN deadline DROP NOT NULL;

CREATE INDEX IF NOT EXISTS projects_lead_idx ON public.projects (lead_id);
CREATE INDEX IF NOT EXISTS projects_customer_idx ON public.projects (customer_id);
CREATE INDEX IF NOT EXISTS projects_commercial_idx ON public.projects (commercial_status);

ALTER TABLE public.user_access_scopes DROP CONSTRAINT IF EXISTS user_access_scopes_scope_type_check;
ALTER TABLE public.user_access_scopes
  ADD CONSTRAINT user_access_scopes_scope_type_check
  CHECK (scope_type = ANY (ARRAY[
    'all_resources',
    'assigned_projects',
    'selected_projects',
    'all_warehouses',
    'selected_warehouses',
    'own_department',
    'selected_departments',
    'own_assigned'
  ]));
