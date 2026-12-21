-- dyar_migration: 002_crm_inventory
-- New tables only. Does not alter or drop legacy leads/projects.

CREATE TABLE IF NOT EXISTS public.contractors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  trade text,
  phone text,
  phone_normalized text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  platform text,
  starts_on date,
  ends_on date,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  full_name text NOT NULL,
  phone text NOT NULL,
  phone_normalized text NOT NULL,
  email text,
  customer_type text,
  status text NOT NULL DEFAULT 'potential',
  first_converted_at timestamptz,
  first_conversion_lead_id uuid UNIQUE,
  created_by_user_id uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customers_phone_normalized_idx ON public.customers (phone_normalized);
CREATE INDEX IF NOT EXISTS customers_status_created_idx ON public.customers (status, created_at);

CREATE TABLE IF NOT EXISTS public.units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  address text NOT NULL,
  area_name text,
  unit_type text NOT NULL,
  area_m2 numeric(18,4),
  finishing_status text,
  requested_work text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS units_customer_idx ON public.units (customer_id);

CREATE TABLE IF NOT EXISTS public.customer_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  lead_id uuid,
  old_status text,
  new_status text NOT NULL,
  changed_by_user_id uuid REFERENCES public.users(id),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lead_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_code text NOT NULL,
  old_status text,
  new_status text NOT NULL,
  changed_by_user_id uuid REFERENCES public.users(id),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES public.customers(id),
  lead_code text,
  actor_user_id uuid REFERENCES public.users(id),
  channel text NOT NULL,
  notes text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  next_followup_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.legacy_lead_customer_map (
  lead_id bigint PRIMARY KEY REFERENCES public.leads(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  match_method text NOT NULL,
  ambiguous boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  project_id bigint REFERENCES public.projects(id),
  name text NOT NULL,
  location_type text NOT NULL CHECK (location_type IN ('warehouse', 'site', 'other')),
  address text,
  area_name text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.stock_locations (code, name, location_type, area_name, status)
VALUES
  ('WH-OCT', 'October warehouse', 'warehouse', '6th of October', 'active'),
  ('WH-TAG', 'El Tagamoa warehouse', 'warehouse', 'El Tagamoa', 'active')
ON CONFLICT (code) DO NOTHING;
